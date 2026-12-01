import { addDays, fromKey, minutes, overlaps, type Task } from "./planner";
import type { PlanDayDraft } from "./plan-schema";
import { prefixedTitle } from "./plan-prefix";

export type PlanScheduleInput = {
  planId: string; prefix?: string; category: string; startDate: string; weekdays: number[]; preferredStart: string; nowIso: string;
  milestones: { id: string; days: PlanDayDraft[] }[]; existing: readonly Task[];
};

export function studyDate(start: string, weekdays: number[], studyDay: number): string | null {
  const wanted = new Set(weekdays);
  let seen = 0;
  for (let offset = 0; offset < 400; offset += 1) {
    const date = addDays(start, offset);
    if (!wanted.has(fromKey(date).getDay())) continue;
    seen += 1;
    if (seen === studyDay) return date;
  }
  return null;
}

export function freeStart(date: string, duration: number, preferred: string, existing: readonly Task[]): string | null {
  for (let start = Math.ceil(minutes(preferred) / 15) * 15; start + duration <= 1440; start += 15) {
    const time = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
    const candidate = { id: "candidate", date, start: time, duration } as Task;
    if (!existing.some(task => overlaps(candidate, task))) return time;
  }
  return null;
}

export function planTasks(input: PlanScheduleInput): Task[] {
  const tasks: Task[] = [];
  let dayOffset = 0;
  input.milestones.forEach((milestone, milestoneIndex) => {
    for (const day of milestone.days) {
      const date = studyDate(input.startDate, input.weekdays, dayOffset + day.day);
      if (!date) continue;
      for (const [taskIndex, draft] of day.tasks.entries()) {
        const start = freeStart(date, draft.minutes, input.preferredStart, [...input.existing, ...tasks]);
        if (!start) continue;
        tasks.push({
          id: `plan-${input.planId}-${milestoneIndex}:${date}:${taskIndex}`, title: prefixedTitle(input.prefix, draft.title), date, start,
          duration: draft.minutes, status: "todo", category: input.category, notes: `Expected result: ${draft.expected}`,
          createdAt: input.nowIso, ...(draft.steps?.length ? { checklist: draft.steps.map(text => ({ text, done: false })) } : {}),
        });
      }
    }
    dayOffset += Math.max(0, ...milestone.days.map(day => day.day));
  });
  return tasks;
}
