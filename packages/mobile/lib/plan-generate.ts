import type { ProviderConfig } from "./ai-client";
import type { ChatMessage } from "./ai-loop";
import {
  MAX_TOTAL_MILESTONES, parsePhases, parsePlanAnswer, parseTaskDetails, parseTaskOutline,
  type PlanDayDraft, type PlanMilestoneDraft, type PlanPhaseDraft, type TaskDetailDay, type TaskOutlineDay,
} from "./plan-schema";

/**
 * A plan is built through small provider calls instead of a single long response:
 * phases for the goal, milestones per phase, task outlines per milestone chunk, then detailed steps/results.
 */
export const MAX_CHUNK_DAYS = 7;
export const MAX_PLAN_TASKS = 300;

export type PlanRequest = { title: string; level?: string; days: number; minutesPerDay: number; language: "en" | "vi" };
export type GeneratedMilestone = Omit<PlanMilestoneDraft, "days"> & { phase: string; days: PlanDayDraft[] };
export type GeneratedPlan = { summary: string; phases: PlanPhaseDraft[]; milestones: GeneratedMilestone[] };
export type GenerateResult = { ok: true; plan: GeneratedPlan } | { ok: false; reason: "invalid" | "provider" | "cancelled" };
export type PlanGenerator = (config: ProviderConfig, messages: ChatMessage[], onText: (delta: string) => void, signal?: AbortSignal) => Promise<{ content: string }>;

type Stage = "phases" | "milestones" | "tasks" | "details";
const RETRY_NOTE = "That JSON was invalid. Return only valid JSON matching the requested shape.";

function header(request: PlanRequest): string {
  const language = request.language === "vi" ? "Vietnamese" : "English";
  return `Reply only with JSON in ${language}. Goal: ${JSON.stringify(request.title)}. Current level: ${JSON.stringify(request.level ?? "")}. Study days in total: ${request.days}. Daily limit: ${request.minutesPerDay} minutes. No URLs.`;
}

function phasesPrompt(request: PlanRequest): string {
  return `STAGE:phases ${header(request)} Split the goal into consecutive phases. Return {"summary":"...","phases":[{"title":"...","days":20,"outcome":"a measurable result"}]}. Use at most 6 phases whose days add up to exactly ${request.days}.`;
}

function milestonesPrompt(request: PlanRequest, phase: PlanPhaseDraft): string {
  return `STAGE:milestones PHASE:${JSON.stringify(phase.title)} ${header(request)} Phase outcome: ${JSON.stringify(phase.outcome)}. Phase length: ${phase.days} study days. Break this phase into its main milestones. Return {"milestones":[{"title":"...","days":10,"outcome":"a measurable result","focus":["..."]}]}. Use at most 4 milestones whose days add up to exactly ${phase.days}.`;
}

function tasksPrompt(request: PlanRequest, milestone: PlanMilestoneDraft, from: number, to: number): string {
  return `STAGE:tasks DAYS:${from}-${to} ${header(request)} Milestone: ${JSON.stringify(milestone.title)}. Outcome: ${JSON.stringify(milestone.outcome)}. List the tasks of study days ${from} to ${to} of this milestone. Return {"days":[{"day":${from},"tasks":[{"title":"...","minutes":45}]}]}. Cover exactly the days ${from} to ${to}, at most 3 tasks and ${request.minutesPerDay} minutes in total per day.`;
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

function coversDays<T extends { day: number }>(items: readonly T[], from: number, to: number): boolean {
  return items.length === to - from + 1 && [...items].sort((a, b) => a.day - b.day).every((item, index) => item.day === from + index);
}

const sumDays = (items: readonly { days: number }[]): number => items.reduce((sum, item) => sum + item.days, 0);
type Step<T> = { ok: true; value: T } | { ok: false; reason: "invalid" | "cancelled" };

export async function generatePlan(
  request: PlanRequest, config: ProviderConfig, generate: PlanGenerator, signal?: AbortSignal, onProgress?: (message: string) => void,
): Promise<GenerateResult> {
  async function ask<T>(prompt: string, read: (text: string) => T | null): Promise<Step<T>> {
    if (signal?.aborted) return { ok: false, reason: "cancelled" };
    const messages: ChatMessage[] = [{ role: "user", content: prompt }];
    const first = await generate(config, messages, () => {}, signal);
    if (signal?.aborted) return { ok: false, reason: "cancelled" };
    const value = read(first.content);
    if (value !== null) return { ok: true, value };
    const retry = await generate(config, [...messages, { role: "assistant", content: first.content }, { role: "user", content: RETRY_NOTE }], () => {}, signal);
    if (signal?.aborted) return { ok: false, reason: "cancelled" };
    const again = read(retry.content);
    return again !== null ? { ok: true, value: again } : { ok: false, reason: "invalid" };
  }

  async function milestonesOf(phase: PlanPhaseDraft): Promise<Step<PlanMilestoneDraft[]>> {
    return ask(milestonesPrompt(request, phase), text => {
      const parsed = parsePlanAnswer(text, "milestones");
      return parsed.ok && "milestones" in parsed.data && sumDays(parsed.data.milestones) === phase.days ? parsed.data.milestones : null;
    });
  }

  async function daysOf(milestone: PlanMilestoneDraft): Promise<Step<PlanDayDraft[]>> {
    const days: PlanDayDraft[] = [];
    for (const { from, to } of chunksOf(milestone.days)) {
      onProgress?.("Planning daily tasks");
      const outline = await ask(tasksPrompt(request, milestone, from, to), text => {
        const parsed = parseTaskOutline(text, request.minutesPerDay);
        return parsed && coversDays(parsed, from, to) ? [...parsed].sort((a, b) => a.day - b.day) : null;
      });
      if (!outline.ok) return outline;
      onProgress?.("Writing task details");
      const details = await ask(detailsPrompt(request, milestone, from, to, outline.value), text => {
        const parsed = parseTaskDetails(text);
        if (!parsed || !coversDays(parsed, from, to)) return null;
        const sorted: TaskDetailDay[] = [...parsed].sort((a, b) => a.day - b.day);
        return sorted.every((day, index) => day.tasks.length === outline.value[index].tasks.length) ? sorted : null;
      });
      if (!details.ok) return details;
      outline.value.forEach((day, index) => days.push({
        day: day.day,
        tasks: day.tasks.map((task, taskIndex) => ({ ...task, ...details.value[index].tasks[taskIndex] })),
      }));
    }
    return { ok: true, value: days };
  }

  try {
    onProgress?.("Planning phases");
    const phases = await ask(phasesPrompt(request), text => {
      const parsed = parsePhases(text);
      return parsed && sumDays(parsed.phases) === request.days ? parsed : null;
    });
    if (!phases.ok) return phases;

    // Every phase gets its own milestone call first, so the whole outline is known before any task is written.
    const outline: { phase: string; milestone: PlanMilestoneDraft }[] = [];
    for (const phase of phases.value.phases) {
      onProgress?.("Planning milestones");
      const found = await milestonesOf(phase);
      if (!found.ok) return found;
      outline.push(...found.value.map(milestone => ({ phase: phase.title, milestone })));
      if (outline.length > MAX_TOTAL_MILESTONES) return { ok: false, reason: "invalid" };
    }

    const milestones: GeneratedMilestone[] = [];
    let taskCount = 0;
    for (const { phase, milestone } of outline) {
      const days = await daysOf(milestone);
      if (!days.ok) return days;
      taskCount += days.value.reduce((sum, day) => sum + day.tasks.length, 0);
      if (taskCount > MAX_PLAN_TASKS) return { ok: false, reason: "invalid" };
      const { days: _length, ...rest } = milestone;
      milestones.push({ ...rest, phase, days: days.value });
    }
    return { ok: true, plan: { summary: phases.value.summary, phases: phases.value.phases, milestones } };
  } catch (error) {
    return { ok: false, reason: signal?.aborted || (error instanceof Error && error.message === "Stopped.") ? "cancelled" : "provider" };
  }
}
