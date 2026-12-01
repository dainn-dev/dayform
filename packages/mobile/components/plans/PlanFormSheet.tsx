import React, { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme, useThemedStyles, type Theme } from "../../hooks/use-theme";
import { useCategories } from "../../lib/categories-context";
import { streamCompletion } from "../../lib/ai-client";
import { readApiKey } from "../../lib/ai-key-expo";
import { useLanguage } from "../../lib/language";
import { addDays, dateKey } from "../../lib/planner";
import { generatePlan, type GeneratedPlan, type PlanProgress, type PlanRequest } from "../../lib/plan-generate";
import { planPrefix } from "../../lib/plan-prefix";
import { planTasks, studyDate } from "../../lib/plan-schedule";
import { usePlans } from "../../lib/plans-context";
import { useSettings } from "../../lib/settings-context";
import { useTasks } from "../../lib/tasks-context";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";
import { PlanProgressView } from "./PlanProgressView";

type Props = { visible: boolean; onClose: () => void };
type Stage = "form" | "loading" | "preview";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function PlanFormSheet({ visible, onClose }: Props) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const s = useThemedStyles(makeStyles);
  const { settings } = useSettings();
  const { visible: categoryIds, label } = useCategories();
  const { tasks, mutate, writesBlocked } = useTasks();
  const plans = usePlans();
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState("");
  const [weeks, setWeeks] = useState(8);
  const [minutesPerDay, setMinutesPerDay] = useState(60);
  const [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5]);
  const [category, setCategory] = useState("Focus");
  const [weekly, setWeekly] = useState(true);
  const [stage, setStage] = useState<Stage>("form");
  const [progress, setProgress] = useState<PlanProgress | null>(null);
  const [draft, setDraft] = useState<GeneratedPlan | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [planId] = useState(() => `p_${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`);
  const saveLock = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  useEffect(() => () => requestController.current?.abort(), []);
  const close = () => { if (saveLock.current) return; requestController.current?.abort(); setStage("form"); setDraft(null); setError(""); onClose(); };

  const createDraft = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) { setError(t("Enter a goal name.")); return; }
    if (!weekdays.length) { setError(t("Choose at least one study day.")); return; }
    setError(""); setProgress(null); setStage("loading");
    const controller = new AbortController();
    requestController.current = controller;
    try {
      const apiKey = await readApiKey();
      const ai = settings.ai;
      if (!apiKey || !ai.enabled || !ai.model.trim()) throw new Error(t("Set up the AI first: base URL, model and API key."));
      const request: PlanRequest = { title: cleanTitle, level: level.trim() || undefined, days: weeks * weekdays.length, minutesPerDay, language: language === "vi" ? "vi" : "en" };
      const result = await generatePlan(request, { baseUrl: ai.baseUrl, model: ai.model, apiKey }, async (_config, messages, onText, signal) => {
        const response = await streamCompletion({ baseUrl: ai.baseUrl, model: ai.model, apiKey }, messages, onText, signal, false);
        return { content: response.content };
      }, controller.signal, setProgress, { outlineOnly: weekly });
      if (controller.signal.aborted) return;
      if (!result.ok) {
        const reason = result.reason === "provider" ? t("Could not reach the AI provider.") : t("The AI could not make a valid plan. Try fewer weeks or a clearer goal.");
        const where = result.stage ? ` ${t("Stopped at: {step}").replace("{step}", t(result.stage))}` : "";
        throw new Error(`${reason}${where}${result.detail ? ` (${result.detail})` : ""}`);
      }
      setDraft(result.plan); setExpanded(0); setStage("preview");
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : t("Could not create the plan.")); setStage("form");
    } finally {
      if (requestController.current === controller) requestController.current = null;
    }
  };

  /** A week-by-week plan stores only its outline; the tasks of each week are made when the week comes (plans screen). */
  const applyWeekly = async (plan: GeneratedPlan) => {
    const start = addDays(dateKey(new Date()), 1);
    let offset = 0;
    const dated = plan.milestones.map(milestone => {
      const length = Math.max(1, milestone.length ?? 1);
      const from = studyDate(start, weekdays, offset + 1) ?? start; const to = studyDate(start, weekdays, offset + length) ?? from;
      offset += length;
      return { from, to };
    });
    const phaseId = (index: number) => `f_${String(index).padStart(8, "0")}`;
    const phases = plan.phases.map((phase, index) => {
      const mine = plan.milestones.flatMap((milestone, i) => (milestone.phase === phase.title ? [dated[i]] : []));
      return { id: phaseId(index), title: phase.title, outcome: phase.outcome, startDate: mine[0]?.from ?? start, endDate: mine[mine.length - 1]?.to ?? start };
    });
    const saved = await plans.add({
      id: planId, title: title.trim(), ...(level.trim() ? { level: level.trim() } : {}), ...(plan.summary ? { summary: plan.summary } : {}), startDate: start,
      endDate: dated[dated.length - 1]?.to ?? start, minutesPerDay, weekdays, category, createdAt: new Date().toISOString(), phases, weekly: true, auto: true, weeks: [],
      milestones: plan.milestones.map((milestone, index) => {
        const phaseIndex = plan.phases.findIndex(phase => phase.title === milestone.phase);
        return { id: `m_${String(index).padStart(8, "0")}`, ...(phaseIndex >= 0 ? { phaseId: phaseId(phaseIndex) } : {}), title: milestone.title, outcome: milestone.outcome, startDate: dated[index].from, endDate: dated[index].to };
      }),
    });
    if (!saved.ok) { setError(t(saved.reason === "limit" ? "You have reached the maximum number of plans." : "Your change could not be saved. Please try again.")); return false; }
    return true;
  };

  const applyPlan = async () => {
    if (!draft || saveLock.current || writesBlocked || !plans.ready || plans.locked) return;
    saveLock.current = true;
    setSaving(true); setError("");
    try {
    if (weekly) {
      if (await applyWeekly(draft)) { setStage("form"); setDraft(null); setError(""); onClose(); }
      return;
    }
    const id = planId;
    const today = addDays(dateKey(new Date()), 1);
    const milestones = draft.milestones.map((milestone, index) => ({ id: `m_${String(index).padStart(8, "0")}`, days: milestone.days }));
    const prefix = planPrefix(title.trim(), plans.items.flatMap(item => (item.prefix ? [item.prefix] : [])));
    const createdTasks = planTasks({ planId: id, prefix, category, startDate: today, weekdays, preferredStart: settings.defaults.startFixed, nowIso: new Date().toISOString(), milestones, existing: tasks });
    const expectedTasks = draft.milestones.reduce((sum, milestone) => sum + milestone.days.reduce((sub, day) => sub + day.tasks.length, 0), 0);
    if (createdTasks.length !== expectedTasks) { setError(t("There is not enough free time to schedule every plan task. Adjust your calendar and try again.")); setSaving(false); return; }
    const milestoneDates = draft.milestones.map((_, index) => createdTasks.filter(task => task.id.startsWith(`plan-${id}-${index}:`)).map(task => task.date!).sort());
    const phaseId = (index: number) => `f_${String(index).padStart(8, "0")}`;
    const phases = draft.phases.map((phase, phaseIndex) => {
      const dates = draft.milestones.flatMap((milestone, index) => (milestone.phase === phase.title ? milestoneDates[index] : [])).sort();
      return { id: phaseId(phaseIndex), title: phase.title, outcome: phase.outcome, startDate: dates[0] ?? today, endDate: dates[dates.length - 1] ?? today };
    });
    const plan = {
      id, title: title.trim(), ...(level.trim() ? { level: level.trim() } : {}), ...(draft.summary ? { summary: draft.summary } : {}), startDate: today,
      endDate: createdTasks.map(task => task.date!).sort().at(-1) ?? today, minutesPerDay, weekdays, prefix, category, createdAt: new Date().toISOString(),
      phases,
      milestones: draft.milestones.map((milestone, index) => {
        const dates = milestoneDates[index];
        const phaseIndex = draft.phases.findIndex(phase => phase.title === milestone.phase);
        return {
          id: `m_${String(index).padStart(8, "0")}`, ...(phaseIndex >= 0 ? { phaseId: phaseId(phaseIndex) } : {}),
          title: milestone.title, outcome: milestone.outcome, startDate: dates[0], endDate: dates[dates.length - 1],
        };
      }),
    };
    const wrote = await mutate(current => {
      const scheduled = planTasks({ planId: id, prefix, category, startDate: today, weekdays, preferredStart: settings.defaults.startFixed, nowIso: plan.createdAt, milestones, existing: current });
      if (scheduled.length !== expectedTasks) throw new Error("schedule-full");
      const ids = new Set(current.map(task => task.id));
      return [...current, ...scheduled.filter(task => !ids.has(task.id))];
    }, { undo: "bulk" });
    if (!wrote) { setError(t("Your change could not be saved. Please try again.")); return; }
    const saved = await plans.add(plan);
    if (!saved.ok) {
      await mutate(current => current.filter(task => !createdTasks.some(created => created.id === task.id)));
      setError(t("Your change could not be saved. Please try again."));
      return;
    }
    setStage("form"); setDraft(null); setError(""); onClose();
    } catch {
      setError(t("Your change could not be saved. Please try again."));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const toggleWeekday = (day: number) => setWeekdays(current => current.includes(day) ? current.filter(item => item !== day) : [...current, day].sort());
  return <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
    <SafeAreaView style={s.root} edges={["top", "bottom", "left", "right"]}>
      <View style={s.top}><View style={s.titles}><Text style={s.eyebrow}>{t("AI STUDY PLAN")}</Text><Text accessibilityRole="header" style={s.heading}>{t(stage === "preview" ? "Review your plan" : "Build a plan")}</Text></View><IconButton icon="close" label={t("Close plan")} onPress={close} /></View>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {stage === "form" && <>
          <Text style={s.label}>{t("What do you want to achieve?")}</Text>
          <TextInput value={title} onChangeText={setTitle} placeholder={t("IELTS 7.0, learn DevOps...")} placeholderTextColor={colors.placeholder} style={s.input} maxLength={120} />
          <Text style={s.label}>{t("Your current level (optional)")}</Text>
          <TextInput value={level} onChangeText={setLevel} placeholder={t("IELTS 5.5, basic Linux...")} placeholderTextColor={colors.placeholder} style={s.input} maxLength={120} />
          <Text style={s.label}>{t("How tasks are made")}</Text><View style={s.row}><Chip label={t("Week by week")} selected={weekly} onPress={() => setWeekly(true)} /><Chip label={t("All at once")} selected={!weekly} onPress={() => setWeekly(false)} /></View>
          <Text style={s.privacy}>{t(weekly ? "Only the outline is made now. Each week's tasks are made when the week comes, from how the week before went." : "Every task of the whole plan is made now.")}</Text>
          <Text style={s.label}>{t("Plan length")}</Text><View style={s.row}>{[4, 8, 12, 24].map(value => <Chip key={value} label={`${value} ${t("weeks")}`} selected={weeks === value} onPress={() => setWeeks(value)} />)}</View>
          <Text style={s.label}>{t("Minutes per study day")}</Text><View style={s.row}>{[30, 60, 90, 120].map(value => <Chip key={value} label={`${value} ${t("min")}`} selected={minutesPerDay === value} onPress={() => setMinutesPerDay(value)} />)}</View>
          <Text style={s.label}>{t("Study days")}</Text><View style={s.row}>{WEEKDAYS.map((day, index) => <Chip key={day} label={t(day)} selected={weekdays.includes(index)} onPress={() => toggleWeekday(index)} />)}</View>
          <Text style={s.label}>{t("Category")}</Text><View style={s.row}>{categoryIds.map(id => <Chip key={id} label={label(id)} selected={category === id} onPress={() => setCategory(id)} />)}</View>
          <Text style={s.privacy}>{t("Only the goal details you enter here are sent to your configured AI provider. Your existing tasks are not shared.")}</Text>
          {error !== "" && <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
          <Button label={t("Create plan with AI")} onPress={() => void createDraft()} block style={s.primary} />
        </>}
        {stage === "loading" && <PlanProgressView progress={progress} />}
        {stage === "preview" && draft && <>
          <Text style={s.privacy}>{title} · {weeks} {t("weeks")} · {minutesPerDay} {t("min per study day")}</Text>
          {draft.summary !== "" && <Text style={s.hint}>{draft.summary}</Text>}
          {draft.milestones.map((milestone, index) => <View key={`${index}-${milestone.title}`} style={s.milestone}>
            {(index === 0 || draft.milestones[index - 1].phase !== milestone.phase) && <Text style={s.dayTitle}>{milestone.phase}</Text>}
            <Pressable onPress={() => setExpanded(expanded === index ? null : index)} accessibilityRole="button" style={s.milestoneHeader}>
              <View style={s.milestoneTitle}><Text style={s.title}>{index + 1}. {milestone.title}</Text><Text style={s.outcome}>{t("Expected")}: {milestone.outcome}</Text></View><Text style={s.hint}>{expanded === index ? "−" : "+"}</Text>
            </Pressable>
            {expanded === index && milestone.days.length === 0 && <Text style={s.hint}>{milestone.length ?? 0} {t("study days")}</Text>}
            {expanded === index && milestone.days.map(day => <View key={day.day} style={s.day}><Text style={s.dayTitle}>{t("Study day")} {day.day}</Text>{day.tasks.map((task, taskIndex) => <View key={`${day.day}-${taskIndex}`} style={s.task}><Text style={s.title}>{task.title}</Text><Text style={s.outcome}>{task.minutes} {t("min")} · {task.expected}</Text>{task.steps?.map((step, stepIndex) => <Text key={stepIndex} style={s.step}>• {step}</Text>)}</View>)}</View>)}
          </View>)}
          {error !== "" && <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
          <Button label={saving ? t("Adding to calendar...") : t(weekly ? "Save plan" : "Add to calendar")} onPress={() => void applyPlan()} disabled={saving || plans.locked || !plans.ready || writesBlocked} block style={s.primary} />
          <Button label={t("Try again")} onPress={() => { setStage("form"); void createDraft(); }} disabled={saving} block style={s.secondary} />
        </>}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

const makeStyles = ({ colors: c, type, font, radius, space, gutter }: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background }, top: { paddingHorizontal: gutter, paddingTop: space.xl, paddingBottom: space.md, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  titles: { flex: 1 }, eyebrow: { ...type.micro, color: c.primary }, heading: { ...type.display, color: c.foreground, marginTop: 4 }, content: { paddingHorizontal: gutter, paddingBottom: space.xxxl },
  label: { ...type.label, ...font.bold, color: c.foreground, marginTop: space.lg, marginBottom: space.sm },
  input: { ...type.body, minHeight: 50, backgroundColor: c.card, borderRadius: radius.md, paddingHorizontal: space.md, color: c.foreground, borderWidth: 1, borderColor: c.inputBorder },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm }, privacy: { ...type.caption, color: c.mutedForeground, marginTop: space.md }, primary: { marginTop: space.xl }, secondary: { marginTop: space.md },
  error: { ...type.meta, color: c.errorBannerText, marginTop: space.md }, hint: { ...type.body, color: c.mutedForeground, marginTop: space.md },
  milestone: { backgroundColor: c.card, borderRadius: radius.md, padding: space.md, marginTop: space.md }, milestoneHeader: { flexDirection: "row", alignItems: "center", gap: space.md }, milestoneTitle: { flex: 1 },
  title: { ...type.subtitle, color: c.foreground }, outcome: { ...type.meta, color: c.mutedForeground, marginTop: 4 }, day: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, marginTop: space.md, paddingTop: space.md },
  dayTitle: { ...type.label, ...font.bold, color: c.primary }, task: { marginTop: space.sm }, step: { ...type.caption, color: c.mutedForeground, marginTop: 2 },
});
