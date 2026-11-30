import { useCallback, useRef, useState } from "react";
import { readApiKey } from "../../lib/ai-key-expo";
import { streamCompletion } from "../../lib/ai-client";
import { createWeek } from "../../lib/plan-weekly";
import type { Plan } from "../../lib/plans";
import { useLanguage } from "../../lib/language";
import { usePlans } from "../../lib/plans-context";
import { useSettings } from "../../lib/settings-context";
import { useTasks } from "../../lib/tasks-context";

export function useCreatePlanWeek() {
  const { language, t } = useLanguage(); const { settings } = useSettings(); const plans = usePlans(); const { tasks, mutate } = useTasks();
  const [working, setWorking] = useState<string | null>(null); const [error, setError] = useState(""); const controller = useRef<AbortController | null>(null);
  const create = useCallback(async (plan: Plan, start: string): Promise<boolean> => {
    if (working || plans.locked) return false;
    setWorking(plan.id); setError(""); const abort = new AbortController(); controller.current = abort;
    try {
      const apiKey = await readApiKey(); const ai = settings.ai;
      if (!apiKey || !ai.enabled || !ai.model.trim()) throw new Error(t("Set up the AI first: base URL, model and API key."));
      const result = await createWeek(plan, start, tasks, { config: { baseUrl: ai.baseUrl, model: ai.model, apiKey }, language: language === "vi" ? "vi" : "en", preferredStart: settings.defaults.startFixed, nowIso: new Date().toISOString(), signal: abort.signal, generate: async (config, messages, onText, signal) => ({ content: (await streamCompletion(config, messages, onText, signal, false)).content }) });
      if (!result.ok) {
        if (result.reason === "cancelled") return false;
        const key = result.reason === "provider" ? "Could not reach the AI provider." : result.reason === "full" ? "There is not enough free time to schedule every plan task. Adjust your calendar and try again." : "The AI could not make a valid plan. Try fewer weeks or a clearer goal.";
        throw new Error(`${t(key)}${result.detail ? ` (${result.detail})` : ""}`);
      }
      const ids = new Set(result.tasks.map(task => task.id));
      if (!await mutate(current => [...current, ...result.tasks.filter(task => !current.some(item => item.id === task.id))], { undo: "bulk" })) throw new Error(t("Your change could not be saved. Please try again."));
      const saved = await plans.addWeek(plan.id, result.week);
      if (!saved.ok) { await mutate(current => current.filter(task => !ids.has(task.id))); throw new Error(t("Your change could not be saved. Please try again.")); }
      return true;
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : t("Could not create the plan.")); return false; }
    finally { if (controller.current === abort) controller.current = null; setWorking(null); }
  }, [language, mutate, plans, settings, t, tasks, working]);
  return { create, working, error, clearError: () => setError("") };
}
