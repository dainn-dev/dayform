import React, { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { PageHeader } from "../menu/PageHeader";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Surface } from "../ui/Surface";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { useLanguage } from "../../lib/language";
import { dateKey, mondayOf } from "../../lib/planner";
import { usePlans } from "../../lib/plans-context";
import type { Plan } from "../../lib/plans";
import { nextWeek, planTotals, previousWeek, weekReview, weekStarts, weekState } from "../../lib/plan-week";
import { useTasks } from "../../lib/tasks-context";
import { useCreatePlanWeek } from "./use-create-plan-week";
import { PlanFormSheet } from "./PlanFormSheet";

/** Management for stored plans: progress, phases and milestones, weekly review, create-next-week and automatic mode. */
export function PlansContent() {
  const { t } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(makeStyles); const plans = usePlans();
  const [creating, setCreating] = useState(false); const [open, setOpen] = useState<string | null>(null);
  return <SafeAreaView style={s.root} edges={["top", "left", "right", "bottom"]}>
    <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      <PageHeader title={t("Study plans")} />
      <AppText tone="muted">{t("Create a week at a time. Each new week reviews the plan tasks from the week before and adapts what comes next.")}</AppText>
      {plans.items.length === 0 ? <Surface style={s.empty}><Ionicons name="map-outline" size={34} color={theme.colors.primary} /><AppText variant="subtitle" weight="bold">{t("No plans yet")}</AppText><AppText tone="muted">{t("Build a plan, then its tasks can be created one week at a time.")}</AppText></Surface>
        : plans.items.map(plan => <PlanCard key={plan.id} plan={plan} expanded={open === plan.id} onToggle={() => setOpen(open === plan.id ? null : plan.id)} />)}
      <Button label={t("Build a plan")} onPress={() => setCreating(true)} block />
    </ScrollView>
    {creating && <PlanFormSheet visible onClose={() => setCreating(false)} />}
  </SafeAreaView>;
}

function PlanCard({ plan, expanded, onToggle }: { plan: Plan; expanded: boolean; onToggle: () => void }) {
  const { t, locale } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(makeStyles); const plans = usePlans(); const { tasks, mutate } = useTasks();
  const maker = useCreatePlanWeek(); const today = dateKey(new Date()); const totals = useMemo(() => planTotals(plan, tasks), [plan, tasks]);
  const percent = totals.total ? Math.round(totals.done * 100 / totals.total) : 0; const next = nextWeek(plan, today);
  const current = mondayOf(today); const previous = previousWeek(plan, current); const review = previous ? weekReview(plan, tasks, previous.start) : null;
  const format = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" });
  const remove = () => Alert.alert(t("Delete plan?"), t("The plan will be removed. Its tasks stay on your calendar."), [{ text: t("Cancel"), style: "cancel" }, { text: t("Delete"), style: "destructive", onPress: () => void plans.remove(plan.id) }]);
  const removeWithTasks = () => Alert.alert(t("Delete plan and tasks?"), t("This removes the plan and every task that belongs to it."), [{ text: t("Cancel"), style: "cancel" }, { text: t("Delete"), style: "destructive", onPress: () => void (async () => { if (await mutate(list => list.filter(task => !task.id.startsWith(`plan-${plan.id}-`)), { undo: "bulk", noXp: true })) await plans.remove(plan.id); })() }]);
  return <Surface style={s.card}>
    <Pressable onPress={onToggle} accessibilityRole="button" style={s.cardTop}>
      <View style={s.grow}><AppText variant="subtitle" weight="bold">{plan.title}</AppText><AppText variant="meta" tone="muted">{format(plan.startDate)} – {format(plan.endDate)} · {plan.weekly ? t("Week by week") : t("All at once")}</AppText></View>
      <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={20} color={theme.colors.mutedForeground} />
    </Pressable>
    <View style={s.progressTop}><AppText variant="meta" tone="muted">{t("Overall progress")}</AppText><AppText variant="meta" weight="bold">{totals.done}/{totals.total} · {percent}%</AppText></View>
    <View style={s.track}><View style={[s.fill, { width: `${percent}%` }]} /></View>
    {plan.weekly && review && <View style={s.review}><AppText variant="label" weight="bold">{t("Previous week review")}</AppText><AppText>{t("Completed {done} of {total} plan tasks").replace("{done}", String(review.done)).replace("{total}", String(review.total))}</AppText>{review.missed.length > 0 && <AppText variant="meta" tone="muted">{t("Not finished")}: {review.missed.join(" · ")}</AppText>}</View>}
    {plan.weekly && <View style={s.auto}><View style={s.grow}><AppText variant="label" weight="bold">{t("Create each week automatically")}</AppText><AppText variant="meta" tone="muted">{t("When the app opens in a new week, AI reviews the last week and creates this week's tasks.")}</AppText></View><Switch value={plan.auto ?? false} onValueChange={value => void plans.setAuto(plan.id, value)} disabled={plans.locked} trackColor={{ false: theme.colors.track, true: theme.colors.primaryTint }} thumbColor={(plan.auto ?? false) ? theme.colors.primary : theme.colors.mutedForeground} /></View>}
    {maker.error !== "" && <AppText variant="meta" color={theme.colors.errorMessage}>{maker.error}</AppText>}
    {plan.weekly && next && <Button label={maker.working === plan.id ? t("Creating this week...") : t("Create next week")} busy={maker.working === plan.id} disabled={maker.working !== null} onPress={() => void maker.create(plan, next)} block />}
    {expanded && <View style={s.details}>
      {plan.summary && <AppText tone="muted">{plan.summary}</AppText>}
      {(plan.phases ?? []).map(phase => <View key={phase.id} style={s.phase}><AppText variant="label" weight="bold" color={theme.colors.primary}>{phase.title}</AppText><AppText variant="meta" tone="muted">{phase.outcome}</AppText>{plan.milestones.filter(item => item.phaseId === phase.id).map(item => <View key={item.id} style={s.milestone}><AppText weight="bold">{item.title}</AppText><AppText variant="meta" tone="muted">{format(item.startDate)} – {format(item.endDate)} · {item.outcome}</AppText></View>)}</View>)}
      {plan.weekly && <View style={s.weeks}>{weekStarts(plan).map((start, index) => { const state = weekState(plan, start, today); const made = plan.weeks?.find(week => week.start === start); const r = made ? weekReview(plan, tasks, start) : null; return <View key={start} style={s.week}><View style={[s.dot, (state === "done" || state === "current" || state === "ready") && s.dotOn]} /><View style={s.grow}><AppText variant="label">{t("Week {number}").replace("{number}", String(index + 1))} · {format(start)}</AppText><AppText variant="meta" tone="muted">{made ? t("{done}/{total} completed").replace("{done}", String(r?.done ?? 0)).replace("{total}", String(r?.total ?? made.tasks)) : t(state === "skipped" ? "Not created" : "Upcoming")}</AppText></View></View>; })}</View>}
      <View style={s.actions}><Button label={t("Delete plan")} variant="secondary" onPress={remove} /><Button label={t("Delete with tasks")} variant="danger" onPress={removeWithTasks} /></View>
    </View>}
  </Surface>;
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.colors.background }, content: { width: "100%", maxWidth: 680, alignSelf: "center", paddingHorizontal: t.gutter, paddingTop: t.space.xl, paddingBottom: t.space.xxxl, gap: t.space.lg },
  empty: { alignItems: "center", gap: t.space.sm }, card: { gap: t.space.md }, cardTop: { flexDirection: "row", alignItems: "center", gap: t.space.md }, grow: { flex: 1 },
  progressTop: { flexDirection: "row", justifyContent: "space-between", gap: t.space.md }, track: { height: 8, backgroundColor: t.colors.track, borderRadius: t.radius.pill, overflow: "hidden" }, fill: { height: 8, backgroundColor: t.colors.primary },
  review: { gap: t.space.xs, padding: t.space.md, backgroundColor: t.colors.muted, borderRadius: t.radius.md }, auto: { flexDirection: "row", alignItems: "center", gap: t.space.md }, details: { gap: t.space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border, paddingTop: t.space.md },
  phase: { gap: t.space.xs }, milestone: { borderLeftWidth: 2, borderLeftColor: t.colors.primaryTint, paddingLeft: t.space.md, marginTop: t.space.sm }, weeks: { gap: t.space.sm }, week: { flexDirection: "row", alignItems: "center", gap: t.space.sm }, dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: t.colors.track }, dotOn: { backgroundColor: t.colors.primary }, actions: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm },
});
