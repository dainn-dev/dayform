import type { ProviderConfig } from "./ai-client";
import type { ChatMessage } from "./ai-loop";
import {
  MAX_TASKS_PER_DAY, MAX_TOTAL_MILESTONES, MIN_TASK_MINUTES, parsePhases, parsePlanAnswer, parseTaskDetails, parseTaskOutline,
  type PlanDayDraft, type PlanMilestoneDraft, type PlanPhaseDraft, type TaskDetailDay, type TaskOutlineDay,
} from "./plan-schema";

/**
 * A plan is built through small provider calls instead of a single long response:
 * phases for the goal, milestones per phase, task outlines per milestone chunk, then detailed steps/results.
 *
 * A long plan needs dozens of calls, so a single bad answer must not throw the whole plan away:
 * day counts that do not add up are rescaled, too many tasks or minutes in a day are trimmed,
 * each call gets up to MAX_ATTEMPTS answers, and details that never fit fall back to the milestone's outcome.
 */
export const MAX_CHUNK_DAYS = 7;
export const MAX_PLAN_TASKS = 300;
export const MAX_MILESTONES_PER_PHASE = 4;
/** Answers asked for per call: the first one and up to two corrections or re-sends. */
export const MAX_ATTEMPTS = 4;
/** Waits before re-sending a request the provider refused or dropped (rate limit, overload, timeout): 3 s, 9 s, 20 s. */
const BACKOFF_MS = [3000, 9000, 20000];
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>(resolve => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
});
/** A 4xx other than 408 / 429 (bad key, unknown model, too long a request) will not get better by asking again. */
const hopeless = (error: unknown) => { const status = providerError(error)?.status; return typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429; };
/** An error of the AI client (it has a `status`; kept structural so this module stays free of React Native imports). */
function providerError(error: unknown): { message: string; status: number | null; retryAfterMs: number | null } | null {
  return error instanceof Error && "status" in error ? error as Error & { status: number | null; retryAfterMs: number | null } : null;
}

export type PlanRequest = { title: string; level?: string; days: number; minutesPerDay: number; language: "en" | "vi" };
export type GeneratedMilestone = Omit<PlanMilestoneDraft, "days"> & { phase: string; days: PlanDayDraft[]; /** Study days of the milestone when its tasks are not written yet (a week-by-week plan). */ length?: number };
export type GeneratedPlan = { summary: string; phases: PlanPhaseDraft[]; milestones: GeneratedMilestone[] };
/** On failure, `stage` is the progress message (English dictionary key) of the step that failed. */
export type GenerateResult = { ok: true; plan: GeneratedPlan } | { ok: false; reason: "invalid" | "provider" | "cancelled"; stage?: string; detail?: string };
export type PlanGenerator = (config: ProviderConfig, messages: ChatMessage[], onText: (delta: string) => void, signal?: AbortSignal) => Promise<{ content: string }>;

/** What the plan looks like so far, reported after every provider call so the screen can show it growing. */
export type PlanProgressMilestone = { phase: string; title: string; outcome: string; days: number; state: "waiting" | "working" | "done"; tasks: number; daysDone: number };
export type PlanProgress = {
  /** English dictionary key of the step that is running now. */
  message: string;
  /** Provider calls answered so far, and how many the plan needs in all (null until the milestones are known). */
  calls: number;
  totalCalls: number | null;
  summary: string;
  phases: PlanPhaseDraft[];
  milestones: PlanProgressMilestone[];
  /** Task titles of the latest answered chunk. */
  latestTasks: string[];
};
const RETRY_NOTE = "That JSON was invalid. Return only valid JSON matching the requested shape.";

/**
 * How many tasks a study day may hold so the whole plan stays within MAX_PLAN_TASKS
 * (24 weeks of 5 days is 120 days: 3 a day would overflow it only after every call was paid for).
 */
export function tasksPerDay(days: number): number {
  return Math.max(1, Math.min(MAX_TASKS_PER_DAY, Math.floor(MAX_PLAN_TASKS / Math.max(1, days))));
}

/**
 * Makes the day counts add up to `total` when the model's arithmetic is off: a proportional rescale
 * (largest remainders, every item keeps at least one day). Null when there are more items than days.
 */
export function fitDays<T extends { days: number }>(items: readonly T[], total: number): T[] | null {
  if (!items.length || items.length > total) return null;
  const sum = items.reduce((acc, item) => acc + item.days, 0);
  if (sum === total) return [...items];
  const spare = total - items.length;
  const extra = sum - items.length;
  const shares = items.map(item => (extra > 0 ? ((item.days - 1) * spare) / extra : spare / items.length));
  const days = shares.map(share => Math.floor(share));
  let left = spare - days.reduce((acc, value) => acc + value, 0);
  const order = shares.map((share, index) => ({ index, rest: share - Math.floor(share) })).sort((a, b) => b.rest - a.rest);
  for (let i = 0; left > 0; i = (i + 1) % order.length, left -= 1) days[order[i].index] += 1;
  return items.map((item, index) => ({ ...item, days: days[index] + 1 }));
}

/** Keeps at most `limit` milestones, folding the days of the extra ones into the last kept one. */
export function capMilestones(items: readonly PlanMilestoneDraft[], limit: number): PlanMilestoneDraft[] {
  if (items.length <= limit) return [...items];
  const kept = items.slice(0, limit);
  const folded = items.slice(limit).reduce((acc, item) => acc + item.days, 0);
  kept[limit - 1] = { ...kept[limit - 1], days: kept[limit - 1].days + folded };
  return kept;
}

/** Trims a day to `perDay` tasks and shrinks the minutes proportionally when they pass the daily limit. */
export function fitDay(day: TaskOutlineDay, perDay: number, minutesPerDay: number): TaskOutlineDay {
  let tasks = day.tasks.slice(0, perDay);
  const sum = tasks.reduce((acc, task) => acc + task.minutes, 0);
  if (sum > minutesPerDay) {
    tasks = tasks.map(task => ({ ...task, minutes: Math.max(MIN_TASK_MINUTES, Math.floor((task.minutes * minutesPerDay) / sum / 5) * 5) }));
    while (tasks.length > 1 && tasks.reduce((acc, task) => acc + task.minutes, 0) > minutesPerDay) tasks = tasks.slice(0, -1);
  }
  return { ...day, tasks };
}

function header(request: PlanRequest): string {
  const language = request.language === "vi" ? "Vietnamese" : "English";
  return `Reply only with JSON in ${language}. Goal: ${JSON.stringify(request.title)}. Current level: ${JSON.stringify(request.level ?? "")}. Study days in total: ${request.days}. Daily limit: ${request.minutesPerDay} minutes. No URLs.`;
}

function phasesPrompt(request: PlanRequest): string {
  return `STAGE:phases ${header(request)} Split the goal into consecutive phases. Return {"summary":"...","phases":[{"title":"...","days":20,"outcome":"a measurable result"}]}. Use at most 6 phases whose days add up to exactly ${request.days}.`;
}

function milestonesPrompt(request: PlanRequest, phase: PlanPhaseDraft): string {
  return `STAGE:milestones PHASE:${JSON.stringify(phase.title)} ${header(request)} Phase outcome: ${JSON.stringify(phase.outcome)}. Phase length: ${phase.days} study days. Break this phase into its main milestones. Return {"milestones":[{"title":"...","days":10,"outcome":"a measurable result","focus":["..."]}]}. Use at most ${MAX_MILESTONES_PER_PHASE} milestones whose days add up to exactly ${phase.days}.`;
}

function tasksPrompt(request: PlanRequest, milestone: PlanMilestoneDraft, from: number, to: number): string {
  const perDay = tasksPerDay(request.days);
  return `STAGE:tasks DAYS:${from}-${to} ${header(request)} Milestone: ${JSON.stringify(milestone.title)}. Outcome: ${JSON.stringify(milestone.outcome)}. List the tasks of study days ${from} to ${to} of this milestone. Return {"days":[{"day":${from},"tasks":[{"title":"...","minutes":45}]}]}. Cover exactly the days ${from} to ${to}, at most ${perDay} task${perDay === 1 ? "" : "s"} and ${request.minutesPerDay} minutes in total per day.`;
}

function detailsPrompt(request: PlanRequest, milestone: PlanMilestoneDraft, from: number, to: number, outline: readonly TaskOutlineDay[]): string {
  const listed = outline.map(day => ({ day: day.day, tasks: day.tasks.map(task => task.title) }));
  return `STAGE:details DAYS:${from}-${to} ${header(request)} Milestone: ${JSON.stringify(milestone.title)}. Tasks: ${JSON.stringify(listed)}. For each task, in the same order, write the concrete steps and the measurable expected result. Return {"days":[{"day":${from},"tasks":[{"steps":["..."],"expected":"a measurable result"}]}]}. Cover exactly the days ${from} to ${to} and the same number of tasks per day.`;
}

/** Consecutive day ranges, each no larger than MAX_CHUNK_DAYS. */
function chunksOf(days: number): { from: number; to: number }[] {
  const chunks: { from: number; to: number }[] = [];
  for (let from = 1; from <= days; from += MAX_CHUNK_DAYS) chunks.push({ from, to: Math.min(days, from + MAX_CHUNK_DAYS - 1) });
  return chunks;
}

/** The days of the asked range only, in order, or null when one of them is missing. */
function daysInRange<T extends { day: number }>(items: readonly T[], from: number, to: number): T[] | null {
  const inside = items.filter(item => item.day >= from && item.day <= to).sort((a, b) => a.day - b.day);
  return inside.length === to - from + 1 && inside.every((item, index) => item.day === from + index) ? inside : null;
}

type Failure = { ok: false; reason: "invalid" | "provider" | "cancelled"; stage?: string; detail?: string };
type Step<T> = { ok: true; value: T } | Failure;

export async function generatePlan(
  request: PlanRequest, config: ProviderConfig, generate: PlanGenerator, signal?: AbortSignal, onProgress?: (progress: PlanProgress) => void,
  options: { outlineOnly?: boolean } = {},
): Promise<GenerateResult> {
  const state: PlanProgress = { message: "Planning phases", calls: 0, totalCalls: null, summary: "", phases: [], milestones: [], latestTasks: [] };
  const report = (patch: Partial<PlanProgress> = {}) => {
    Object.assign(state, patch);
    onProgress?.({ ...state, phases: [...state.phases], milestones: state.milestones.map(m => ({ ...m })), latestTasks: [...state.latestTasks] });
  };
  const perDay = tasksPerDay(request.days);

  /**
   * One provider call with up to MAX_ATTEMPTS answers: an unreadable answer goes back with a correction note,
   * a failed request (timeout, network blip) is simply sent again. Only the last failure counts.
   */
  async function ask<T>(prompt: string, read: (text: string) => T | null): Promise<Step<T>> {
    let messages: ChatMessage[] = [{ role: "user", content: prompt }];
    let reason: "invalid" | "provider" = "invalid";
    let detail: string | undefined;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (signal?.aborted) return { ok: false, reason: "cancelled" };
      let content: string;
      try {
        content = (await generate(config, messages, () => {}, signal)).content;
      } catch (error) {
        if (signal?.aborted || (error instanceof Error && error.message === "Stopped.")) return { ok: false, reason: "cancelled" };
        reason = "provider";
        const known = providerError(error);
        if (known) detail = known.status ? `${known.status}: ${known.message}` : known.message;
        if (hopeless(error)) break;
        if (known && attempt < MAX_ATTEMPTS - 1) await sleep(known.retryAfterMs ?? BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)], signal);
        continue;
      }
      if (signal?.aborted) return { ok: false, reason: "cancelled" };
      const value = read(content);
      if (value !== null) { state.calls += 1; return { ok: true, value }; }
      reason = "invalid";
      messages = [{ role: "user", content: prompt }, { role: "assistant", content }, { role: "user", content: RETRY_NOTE }];
    }
    return { ok: false, reason, stage: state.message, ...(reason === "provider" && detail ? { detail } : {}) };
  }

  async function milestonesOf(phase: PlanPhaseDraft): Promise<Step<PlanMilestoneDraft[]>> {
    return ask(milestonesPrompt(request, phase), text => {
      const parsed = parsePlanAnswer(text, "milestones");
      if (!parsed.ok || !("milestones" in parsed.data)) return null;
      return fitDays(capMilestones(parsed.data.milestones, MAX_MILESTONES_PER_PHASE), phase.days);
    });
  }

  async function daysOf(milestone: PlanMilestoneDraft, slot: number): Promise<Step<PlanDayDraft[]>> {
    const days: PlanDayDraft[] = [];
    state.milestones[slot].state = "working";
    for (const { from, to } of chunksOf(milestone.days)) {
      report({ message: "Planning daily tasks" });
      const outline = await ask(tasksPrompt(request, milestone, from, to), text => {
        // Daily limits are repaired rather than rejected, so only a missing day costs another answer.
        const parsed = parseTaskOutline(text, Number.POSITIVE_INFINITY);
        const inside = parsed && daysInRange(parsed, from, to);
        return inside ? inside.map(day => fitDay(day, perDay, request.minutesPerDay)) : null;
      });
      if (!outline.ok) return outline;
      report({ message: "Writing task details", latestTasks: outline.value.flatMap(day => day.tasks.map(task => task.title)) });
      const details = await ask(detailsPrompt(request, milestone, from, to, outline.value), text => {
        const parsed = parseTaskDetails(text);
        const inside = parsed && daysInRange(parsed, from, to);
        return inside && inside.every((day, index) => day.tasks.length >= outline.value[index].tasks.length) ? inside : null;
      });
      if (!details.ok && details.reason === "cancelled") return details;
      // Details are extra: when they never fit, each task keeps its title and minutes and expects the milestone's outcome.
      const detailDays: TaskDetailDay[] | null = details.ok ? details.value : null;
      if (!details.ok) state.calls += 1;
      outline.value.forEach((day, index) => days.push({
        day: day.day,
        tasks: day.tasks.map((task, taskIndex) => ({ ...task, ...(detailDays?.[index].tasks[taskIndex] ?? { expected: milestone.outcome }) })),
      }));
      state.milestones[slot].tasks = days.reduce((sum, day) => sum + day.tasks.length, 0);
      state.milestones[slot].daysDone = days.length;
    }
    state.milestones[slot].state = "done";
    return { ok: true, value: days };
  }

  try {
    report();
    const phases = await ask(phasesPrompt(request), text => {
      const parsed = parsePhases(text);
      const fitted = parsed && fitDays(parsed.phases, request.days);
      return parsed && fitted ? { summary: parsed.summary, phases: fitted } : null;
    });
    if (!phases.ok) return phases;
    state.summary = phases.value.summary;
    state.phases = phases.value.phases;

    // Every phase gets its own milestone call first, so the whole outline is known before any task is written.
    const outline: { phase: string; milestone: PlanMilestoneDraft }[] = [];
    for (const phase of phases.value.phases) {
      report({ message: "Planning milestones" });
      const found = await milestonesOf(phase);
      if (!found.ok) return found;
      outline.push(...found.value.map(milestone => ({ phase: phase.title, milestone })));
      state.milestones.push(...found.value.map(m => ({ phase: phase.title, title: m.title, outcome: m.outcome, days: m.days, state: "waiting" as const, tasks: 0, daysDone: 0 })));
      if (outline.length > MAX_TOTAL_MILESTONES) return { ok: false, reason: "invalid", stage: "Planning milestones" };
    }
    // Each chunk of days costs two calls (task outline, then details).
    state.totalCalls = state.calls + (options.outlineOnly ? 0 : outline.reduce((sum, { milestone }) => sum + 2 * chunksOf(milestone.days).length, 0));

    if (options.outlineOnly) {
      // A week-by-week plan stops here: the tasks of each week are asked for when that week comes.
      report({ message: "Plan ready", latestTasks: [] });
      return { ok: true, plan: { summary: phases.value.summary, phases: phases.value.phases, milestones: outline.map(({ phase, milestone }) => { const { days: _length, ...rest } = milestone; return { ...rest, phase, days: [], length: _length }; }) } };
    }
    const milestones: GeneratedMilestone[] = [];
    for (const [index, { phase, milestone }] of outline.entries()) {
      const days = await daysOf(milestone, index);
      if (!days.ok) return days;
      const { days: _length, ...rest } = milestone;
      milestones.push({ ...rest, phase, days: days.value });
    }
    report({ message: "Plan ready", latestTasks: [] });
    return { ok: true, plan: { summary: phases.value.summary, phases: phases.value.phases, milestones } };
  } catch (error) {
    return { ok: false, reason: signal?.aborted || (error instanceof Error && error.message === "Stopped.") ? "cancelled" : "provider", stage: state.message };
  }
}
