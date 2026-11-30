import type { ProviderConfig } from "./ai-client";
import type { ChatMessage } from "./ai-loop";
import { parsePlanAnswer, type PlanDayDraft, type PlanMilestoneDraft } from "./plan-schema";

export type PlanRequest = { title: string; level?: string; days: number; minutesPerDay: number; language: "en" | "vi" };
export type GeneratedPlan = { summary: string; milestones: (Omit<PlanMilestoneDraft, "days"> & { days: PlanDayDraft[] })[] };
export type GenerateResult = { ok: true; plan: GeneratedPlan } | { ok: false; reason: "invalid" | "provider" | "cancelled" };
export type PlanGenerator = (config: ProviderConfig, messages: ChatMessage[], onText: (delta: string) => void, signal?: AbortSignal) => Promise<{ content: string }>;

function prompt(request: PlanRequest, kind: "milestones" | "days", milestone?: PlanMilestoneDraft): string {
  const language = request.language === "vi" ? "Vietnamese" : "English";
  const base = `Reply only with JSON in ${language}. Goal: ${JSON.stringify(request.title)}. Current level: ${JSON.stringify(request.level ?? "")}. Study days: ${request.days}. Daily limit: ${request.minutesPerDay} minutes. No URLs.`;
  if (kind === "milestones") return `${base} Return {"summary":"...","milestones":[{"title":"...","days":21,"outcome":"a measurable result","focus":["..."]}]}. Use at most 8 milestones whose days add up to ${request.days}.`;
  return `${base} Milestone: ${JSON.stringify(milestone?.title)}. Outcome: ${JSON.stringify(milestone?.outcome)}. Return {"days":[{"day":1,"tasks":[{"title":"...","minutes":45,"steps":["..."],"expected":"a measurable result"}]}]}. Cover exactly ${milestone?.days ?? 0} study days, at most 3 tasks and ${request.minutesPerDay} minutes per day.`;
}

export async function generatePlan(request: PlanRequest, config: ProviderConfig, generate: PlanGenerator, signal?: AbortSignal, onProgress?: (message: string) => void): Promise<GenerateResult> {
  const ask = async (kind: "milestones" | "days", milestone?: PlanMilestoneDraft) => {
    const messages: ChatMessage[] = [{ role: "user", content: prompt(request, kind, milestone) }];
    const first = await generate(config, messages, () => {}, signal);
    const parsed = parsePlanAnswer(first.content, kind, request.minutesPerDay);
    const fits = (data: { milestones: PlanMilestoneDraft[] } | { days: PlanDayDraft[] }): boolean => "milestones" in data
      ? data.milestones.reduce((sum, item) => sum + item.days, 0) === request.days
      : data.days.length === milestone?.days && [...data.days].sort((a, b) => a.day - b.day).every((day, index) => day.day === index + 1);
    if (signal?.aborted) return null;
    if (parsed.ok && fits(parsed.data)) return parsed.data;
    const retry = await generate(config, [...messages, { role: "assistant", content: first.content }, { role: "user", content: "That JSON was invalid. Return only valid JSON matching the requested shape." }], () => {}, signal);
    const second = parsePlanAnswer(retry.content, kind, request.minutesPerDay);
    return second.ok && fits(second.data) ? second.data : null;
  };
  try {
    onProgress?.("Planning milestones");
    const outline = await ask("milestones");
    if (!outline || !("milestones" in outline)) return { ok: false, reason: "invalid" };
    const milestones: GeneratedPlan["milestones"] = [];
    for (const milestone of outline.milestones) {
      if (signal?.aborted) return { ok: false, reason: "cancelled" };
      onProgress?.("Planning daily tasks");
      const days = await ask("days", milestone);
      if (!days || !("days" in days)) return { ok: false, reason: "invalid" };
      milestones.push({ ...milestone, days: [...days.days].sort((a, b) => a.day - b.day) });
      if (milestones.reduce((total, item) => total + item.days.reduce((sum, day) => sum + day.tasks.length, 0), 0) > 300) return { ok: false, reason: "invalid" };
    }
    return { ok: true, plan: { summary: "", milestones } };
  } catch (error) {
    return { ok: false, reason: signal?.aborted || (error instanceof Error && error.message === "Stopped.") ? "cancelled" : "provider" };
  }
}
