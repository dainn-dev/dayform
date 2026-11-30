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

export type PlanMilestoneDraft = z.infer<typeof milestoneSchema>;
export type PlanDayDraft = z.infer<typeof daySchema>;
export type PlanAnswer = { ok: true; data: { milestones: PlanMilestoneDraft[] } | { days: PlanDayDraft[] } } | { ok: false; reason: "invalid" };

function jsonText(text: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  return (fenced?.[1] ?? text).trim();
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
