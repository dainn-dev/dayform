import type { ProviderConfig } from "./ai-client";
import type { ChatMessage } from "./ai-loop";
import { fitDay, tasksPerDay, type PlanGenerator } from "./plan-generate";
import { parsePlanAnswer, type PlanDayDraft } from "./plan-schema";
import { freeStart } from "./plan-schedule";
import type { Task } from "./planner";
import type { Plan, PlanWeek } from "./plans";
import { previousWeek, weekReview, weekSlots, type WeekReview } from "./plan-week";

/**
 * One week of a week-by-week plan: a single provider call that sees the goal, the milestones of the week and how the
 * week before went (finished / planned and the titles left undone); the tasks are then placed on free times of the study days.
 * Only plan data goes to the provider, never the user's other tasks.
 */
const ATTEMPTS = 3;
const BACKOFF_MS = [3000, 9000];
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>(resolve => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
});

export type WeekFailure = "invalid" | "provider" | "cancelled" | "full" | "no-days";
export type WeekResult = { ok: true; tasks: Task[]; week: PlanWeek } | { ok: false; reason: WeekFailure; detail?: string };

export function reviewLine(review: WeekReview | null, language: "en" | "vi"): string {
  if (!review || review.total === 0) return language === "vi" ? "Tuần trước không có việc nào của lộ trình." : "Last week had no tasks of this plan.";
  const base = language === "vi"
    ? `Tuần trước hoàn thành ${review.done}/${review.total} việc (${review.minutesDone}/${review.minutesPlanned} phút).`
    : `Last week ${review.done} of ${review.total} tasks were finished (${review.minutesDone} of ${review.minutesPlanned} minutes).`;
  return review.missed.length ? `${base} ${language === "vi" ? "Chưa làm" : "Not done"}: ${JSON.stringify(review.missed)}.` : base;
}

export function weekPrompt(plan: Plan, start: string, review: WeekReview | null, language: "en" | "vi"): string {
  const slots = weekSlots(plan, start);
  const milestones = [...new Set(slots.map(slot => slot.milestoneIndex))].map(index => plan.milestones[index]).filter(Boolean);
  const perDay = tasksPerDay(Math.max(1, slots.length * 4));
  const first = previousWeek(plan, start) === null;
  return `STAGE:week Reply only with JSON in ${language === "vi" ? "Vietnamese" : "English"}. Goal: ${JSON.stringify(plan.title)}. Current level: ${JSON.stringify(plan.level ?? "")}. `
    + `Plan summary: ${JSON.stringify(plan.summary ?? "")}. Milestones of this week: ${JSON.stringify(milestones.map(m => ({ title: m.title, outcome: m.outcome })))}. `
    + `${first ? "This is the first week." : reviewLine(review, language)} `
    + `${first ? "" : "Adapt: repeat or simplify what was not done before moving on; if everything was finished you may go a little further. "}`
    + `Write the tasks of ${slots.length} study days (days 1 to ${slots.length}), at most ${perDay} tasks and ${plan.minutesPerDay} minutes in total per day. `
    + `Return {"days":[{"day":1,"tasks":[{"title":"...","minutes":45,"steps":["..."],"expected":"a measurable result"}]}]}. No URLs.`;
}

export type WeekDeps = { generate: PlanGenerator; config: ProviderConfig; signal?: AbortSignal; language: "en" | "vi"; preferredStart: string; nowIso: string };

export async function createWeek(plan: Plan, start: string, existing: readonly Task[], deps: WeekDeps): Promise<WeekResult> {
  const slots = weekSlots(plan, start);
  if (!slots.length) return { ok: false, reason: "no-days" };
  const prev = previousWeek(plan, start);
  const review = prev ? weekReview(plan, existing, prev.start) : null;
  const prompt = weekPrompt(plan, start, review, deps.language);
  const perDay = tasksPerDay(Math.max(1, slots.length * 4));
  let messages: ChatMessage[] = [{ role: "user", content: prompt }];
  let days: PlanDayDraft[] | null = null;
  let reason: WeekFailure = "invalid";
  let detail: string | undefined;
  for (let attempt = 0; attempt < ATTEMPTS && !days; attempt += 1) {
    if (deps.signal?.aborted) return { ok: false, reason: "cancelled" };
    let content: string;
    try {
      content = (await deps.generate(deps.config, messages, () => {}, deps.signal)).content;
    } catch (error) {
      if (deps.signal?.aborted || (error instanceof Error && error.message === "Stopped.")) return { ok: false, reason: "cancelled" };
      reason = "provider"; detail = error instanceof Error ? error.message : undefined;
      const status = (error as { status?: number | null }).status;
      if (typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429) break;
      if (attempt < ATTEMPTS - 1) await sleep(BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)], deps.signal);
      continue;
    }
    const parsed = parsePlanAnswer(content, "days");
    const list = parsed.ok && "days" in parsed.data ? parsed.data.days : null;
    if (list && slots.every(slot => list.some(day => day.day === slot.day))) {
      days = slots.map(slot => {
        const day = list.find(item => item.day === slot.day)!;
        const fitted = fitDay({ day: day.day, tasks: day.tasks.map(({ title, minutes }) => ({ title, minutes })) }, perDay, plan.minutesPerDay);
        return { ...day, tasks: fitted.tasks.map(task => ({ ...day.tasks.find(detail => detail.title === task.title)!, ...task })) };
      });
      break;
    }
    reason = "invalid"; detail = undefined;
    messages = [{ role: "user", content: prompt }, { role: "assistant", content }, { role: "user", content: "That JSON was invalid or missed a day. Return only valid JSON matching the requested shape." }];
  }
  if (!days) return { ok: false, reason, ...(detail ? { detail } : {}) };
  const tasks: Task[] = [];
  for (const slot of slots) {
    for (const [n, draft] of days.find(day => day.day === slot.day)!.tasks.entries()) {
      const time = freeStart(slot.date, draft.minutes, deps.preferredStart, [...existing, ...tasks]);
      if (!time) return { ok: false, reason: "full" };
      tasks.push({
        id: `plan-${plan.id}-${slot.milestoneIndex}:${slot.date}:${n}`, title: draft.title, date: slot.date, start: time, duration: draft.minutes,
        status: "todo", category: plan.category, notes: `Expected result: ${draft.expected}`, createdAt: deps.nowIso,
        ...(draft.steps?.length ? { checklist: draft.steps.map(text => ({ text, done: false })) } : {}),
      });
    }
  }
  const week: PlanWeek = { start, createdAt: deps.nowIso, tasks: tasks.length, ...(review && prev ? { prevDone: review.done, prevTotal: review.total } : {}) };
  return { ok: true, tasks, week };
}
