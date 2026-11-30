import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import { useLanguage } from "../../lib/language";
import type { PlanProgress, PlanProgressMilestone } from "../../lib/plan-generate";

/** The loading stage of the plan sheet: what every AI call has produced so far, so the user sees the plan grow. */
export function PlanProgressView({ progress }: { progress: PlanProgress | null }) {
  const { t } = useLanguage();
  const s = useThemedStyles(makeStyles);
  const message = t(progress?.message ?? "Planning phases");
  const calls = progress?.calls ?? 0;
  const total = progress?.totalCalls ?? null;
  const share = total ? Math.min(1, calls / total) : 0;
  const stepLine = total
    ? t("Step {done} of {total}").replace("{done}", String(Math.min(total, calls + 1))).replace("{total}", String(total))
    : t("Step {done}").replace("{done}", String(calls + 1));
  const milestones = progress?.milestones ?? [];
  const tasksSoFar = milestones.reduce((sum, m) => sum + m.tasks, 0);

  return <View>
    <Text accessibilityLiveRegion="polite" style={s.message}>{message}</Text>
    <Text style={s.meta}>{stepLine}{tasksSoFar > 0 ? ` · ${t("{count} tasks ready").replace("{count}", String(tasksSoFar))}` : ""}</Text>
    <View style={s.track} accessibilityRole="progressbar" accessibilityValue={total ? { min: 0, max: total, now: calls } : undefined}>
      <View style={[s.fill, total ? { width: `${Math.round(share * 100)}%` } : s.fillUnknown]} />
    </View>

    {progress?.summary ? <Text style={s.summary}>{progress.summary}</Text> : null}

    {(progress?.phases ?? []).map(phase => {
      const own = milestones.filter(m => m.phase === phase.title);
      return <View key={phase.title} style={s.card}>
        <Text style={s.phase}>{phase.title}</Text>
        <Text style={s.meta}>{t("{count} study days").replace("{count}", String(phase.days))} · {phase.outcome}</Text>
        {own.map((milestone, index) => <MilestoneRow key={`${index}-${milestone.title}`} milestone={milestone} styles={s} />)}
      </View>;
    })}

    {progress && progress.latestTasks.length > 0 && <View style={s.card}>
      <Text style={s.phase}>{t("Just planned")}</Text>
      {progress.latestTasks.map((title, index) => <Text key={`${index}-${title}`} style={s.task}>• {title}</Text>)}
    </View>}

    <Text style={s.privacy}>{t("The AI is preparing a schedule. Your existing tasks are not sent to it.")}</Text>
  </View>;
}

function MilestoneRow({ milestone, styles: s }: { milestone: PlanProgressMilestone; styles: ReturnType<typeof makeStyles> }) {
  const { t } = useLanguage();
  const mark = milestone.state === "done" ? "✓" : milestone.state === "working" ? "●" : "○";
  const detail = milestone.state === "done"
    ? t("{count} tasks").replace("{count}", String(milestone.tasks))
    : milestone.state === "working"
      ? t("day {done} of {total}").replace("{done}", String(milestone.daysDone)).replace("{total}", String(milestone.days))
      : t("{count} study days").replace("{count}", String(milestone.days));
  return <View style={s.row}>
    <Text style={[s.mark, milestone.state === "waiting" && s.waiting]}>{mark}</Text>
    <View style={s.rowText}>
      <Text style={[s.title, milestone.state === "waiting" && s.waiting]}>{milestone.title}</Text>
      <Text style={s.meta}>{detail}</Text>
    </View>
  </View>;
}

const makeStyles = ({ colors: c, type, font, radius, space }: Theme) => StyleSheet.create({
  message: { ...type.subtitle, color: c.foreground, marginTop: space.md },
  meta: { ...type.meta, color: c.mutedForeground, marginTop: 2 },
  track: { height: 6, borderRadius: 3, backgroundColor: c.border, marginTop: space.sm, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: c.primary },
  fillUnknown: { width: "8%" },
  summary: { ...type.body, color: c.mutedForeground, marginTop: space.md },
  card: { backgroundColor: c.card, borderRadius: radius.md, padding: space.md, marginTop: space.md },
  phase: { ...type.label, ...font.bold, color: c.primary },
  row: { flexDirection: "row", gap: space.sm, marginTop: space.sm },
  mark: { ...type.body, color: c.primary, width: 16 },
  waiting: { color: c.mutedForeground },
  rowText: { flex: 1 },
  title: { ...type.body, color: c.foreground },
  task: { ...type.caption, color: c.foreground, marginTop: 2 },
  privacy: { ...type.caption, color: c.mutedForeground, marginTop: space.md },
});
