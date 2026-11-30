import { addDays, fromKey, mondayOf, type Task } from "./planner";
import type { Plan, PlanWeek } from "./plans";

export const MAX_LISTED_TITLES = 8;
export type WeekSlot = { date: string; day: number; milestoneIndex: number };
export type WeekReview = { total: number; done: number; minutesPlanned: number; minutesDone: number; missed: string[] };
export type WeekState = "done" | "current" | "ready" | "upcoming" | "skipped";
export const planTaskPrefix = (id: string) => `plan-${id}-`;
export const isPlanTask = (task: Pick<Task, "id">, id: string) => task.id.startsWith(planTaskPrefix(id));
export function weekStarts(plan: Pick<Plan, "startDate" | "endDate">): string[] {
  const out: string[] = [];
  for (let start = mondayOf(plan.startDate); start <= plan.endDate && out.length < 80; start = addDays(start, 7)) out.push(start);
  return out;
}
function milestoneIndexOf(plan: Pick<Plan, "milestones">, date: string): number {
  const index = plan.milestones.findIndex(m => m.startDate <= date && date <= m.endDate);
  if (index >= 0) return index;
  let nearest = 0;
  plan.milestones.forEach((milestone, i) => { if (milestone.startDate <= date) nearest = i; });
  return nearest;
}
export function weekSlots(plan: Pick<Plan, "startDate" | "endDate" | "weekdays" | "milestones">, start: string): WeekSlot[] {
  const wanted = new Set(plan.weekdays); const slots: WeekSlot[] = [];
  for (let offset = 0; offset < 7; offset++) {
    const date = addDays(start, offset);
    if (date >= plan.startDate && date <= plan.endDate && wanted.has(fromKey(date).getDay())) slots.push({ date, day: slots.length + 1, milestoneIndex: milestoneIndexOf(plan, date) });
  }
  return slots;
}
export function weekReview(plan: Pick<Plan, "id">, tasks: readonly Task[], start: string): WeekReview {
  const end = addDays(start, 6); const mine = tasks.filter(t => isPlanTask(t, plan.id) && t.date !== null && t.date >= start && t.date <= end);
  const done = mine.filter(t => t.status === "done"); const sum = (items: readonly Task[]) => items.reduce((n, t) => n + t.duration, 0);
  return { total: mine.length, done: done.length, minutesPlanned: sum(mine), minutesDone: sum(done), missed: mine.filter(t => t.status !== "done").sort((a,b) => (a.date??"").localeCompare(b.date??"")).map(t => t.title).slice(0, MAX_LISTED_TITLES) };
}
export function dueWeek(plan: Plan, today: string): string | null {
  if (!plan.weekly) return null; const start = mondayOf(today);
  return plan.weeks?.some(w => w.start === start) || !weekSlots(plan, start).some(slot => slot.date >= today) ? null : start;
}
export function nextWeek(plan: Plan, today: string): string | null {
  if (!plan.weekly) return null; const current = mondayOf(today);
  return weekStarts(plan).find(start => start >= current && !plan.weeks?.some(w => w.start === start) && weekSlots(plan, start).length > 0) ?? null;
}
export function previousWeek(plan: Plan, start: string): PlanWeek | null {
  const found = (plan.weeks ?? []).filter(w => w.start < start); return found.length ? found[found.length - 1] : null;
}
export function weekState(plan: Plan, start: string, today: string): WeekState {
  const current = mondayOf(today); const made = plan.weeks?.some(w => w.start === start) ?? false;
  return made ? start < current ? "done" : start === current ? "current" : "ready" : start < current ? "skipped" : "upcoming";
}
export function planTotals(plan: Pick<Plan, "id">, tasks: readonly Task[]) {
  const mine = tasks.filter(t => isPlanTask(t, plan.id)); return { total: mine.length, done: mine.filter(t => t.status === "done").length };
}
