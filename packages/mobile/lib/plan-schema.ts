import { z } from "zod";

export const MAX_MILESTONES = 8;
export const MAX_TASKS_PER_DAY = 3;
export const MIN_TASK_MINUTES = 5;
export const MAX_TASK_MINUTES = 240;

const milestoneSchema = z.object({
  title: z.string().min(1).max(120), days: z.number().int().min(1).max(180),
  outcome: z.string().min(1).max(300), focus: z.array(z.string().min(1).max(120)).max(8).optional(),
});
const daySchema = z.object({
  day: z.number().int().min(1).max(180),
  tasks: z.array(z.object({
    title: z.string().min(1).max(200), minutes: z.number().int().min(MIN_TASK_MINUTES).max(MAX_TASK_MINUTES),
    steps: z.array(z.string().min(1).max(200)).max(30).optional(), expected: z.string().min(1).max(300),
  })).min(1).max(MAX_TASKS_PER_DAY),
});

/** Milestones of one phase are requested separately, so long plans may have more than one response's worth. */
export const MAX_TOTAL_MILESTONES = 24;
export const MAX_PHASES = 6;

const phaseSchema = z.object({ title: z.string().min(1).max(120), days: z.number().int().min(1).max(180), outcome: z.string().min(1).max(300) });
const taskOutlineDaySchema = z.object({
  day: z.number().int().min(1).max(180),
  tasks: z.array(z.object({ title: z.string().min(1).max(200), minutes: z.number().int().min(MIN_TASK_MINUTES).max(MAX_TASK_MINUTES) })).min(1).max(MAX_TASKS_PER_DAY),
});
const taskDetailDaySchema = z.object({
  day: z.number().int().min(1).max(180),
  tasks: z.array(z.object({ steps: z.array(z.string().min(1).max(200)).max(30).optional(), expected: z.string().min(1).max(300) })).min(1).max(MAX_TASKS_PER_DAY),
});

export type PlanPhaseDraft = z.infer<typeof phaseSchema>;
export type TaskOutlineDay = z.infer<typeof taskOutlineDaySchema>;
export type TaskDetailDay = z.infer<typeof taskDetailDaySchema>;
export type PlanMilestoneDraft = z.infer<typeof milestoneSchema>;
export type PlanDayDraft = z.infer<typeof daySchema>;
export type PlanAnswer = { ok: true; data: { milestones: PlanMilestoneDraft[] } | { days: PlanDayDraft[] } } | { ok: false; reason: "invalid" };

function jsonText(text: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  return (fenced?.[1] ?? text).trim();
}

function parseJson(text: string): unknown {
  try { return JSON.parse(jsonText(text)); } catch { return undefined; }
}

function hasUniqueDays(days: readonly { day: number }[]): boolean {
  return new Set(days.map(item => item.day)).size === days.length;
}

/** Stage 1: the phases of the whole plan. */
export function parsePhases(text: string): { summary: string; phases: PlanPhaseDraft[] } | null {
  const parsed = z.object({ summary: z.string().max(500).optional(), phases: z.array(phaseSchema).min(1).max(MAX_PHASES) }).safeParse(parseJson(text));
  return parsed.success ? { summary: parsed.data.summary ?? "", phases: parsed.data.phases } : null;
}

/** Stage 3: one line per task of a few days (titles and minutes only). */
export function parseTaskOutline(text: string, minutesPerDay: number): TaskOutlineDay[] | null {
  const parsed = z.object({ days: z.array(taskOutlineDaySchema).min(1).max(31) }).safeParse(parseJson(text));
  if (!parsed.success || !hasUniqueDays(parsed.data.days)) return null;
  const overLimit = parsed.data.days.some(day => day.tasks.reduce((sum, task) => sum + task.minutes, 0) > minutesPerDay);
  return overLimit ? null : parsed.data.days;
}

/** Stage 4: the steps and the expected result of each task of a few days. */
export function parseTaskDetails(text: string): TaskDetailDay[] | null {
  const parsed = z.object({ days: z.array(taskDetailDaySchema).min(1).max(31) }).safeParse(parseJson(text));
  return parsed.success && hasUniqueDays(parsed.data.days) ? parsed.data.days : null;
}

export function parsePlanAnswer(text: string, kind: "milestones" | "days", minutesPerDay = 480): PlanAnswer {
  let raw: unknown;
  try { raw = JSON.parse(jsonText(text)); } catch { return { ok: false, reason: "invalid" }; }
  if (kind === "milestones") {
    const parsed = z.object({ summary: z.string().max(500).optional(), milestones: z.array(milestoneSchema).min(1).max(MAX_MILESTONES) }).safeParse(raw);
    return parsed.success ? { ok: true, data: { milestones: parsed.data.milestones } } : { ok: false, reason: "invalid" };
  }
  const parsed = z.object({ days: z.array(daySchema).min(1).max(180) }).safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const numbers = parsed.data.days.map(day => day.day);
  if (new Set(numbers).size !== numbers.length) return { ok: false, reason: "invalid" };
  const overLimit = parsed.data.days.some(day => day.tasks.reduce((sum, task) => sum + task.minutes, 0) > minutesPerDay);
  return overLimit ? { ok: false, reason: "invalid" } : { ok: true, data: parsed.data };
}
