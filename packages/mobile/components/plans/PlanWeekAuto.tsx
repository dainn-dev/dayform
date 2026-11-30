import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { streamCompletion } from "../../lib/ai-client";
import { readApiKey } from "../../lib/ai-key-expo";
import { useLanguage } from "../../lib/language";
import { dateKey } from "../../lib/planner";
import { dueWeek } from "../../lib/plan-week";
import { createWeek } from "../../lib/plan-weekly";
import { usePlans } from "../../lib/plans-context";
import { useSettings } from "../../lib/settings-context";
import { useTasks } from "../../lib/tasks-context";

/**
 * Makes the tasks of the current week of every week-by-week plan with "automatic" on, once the week has begun:
 * at start and whenever the app comes to the front. The AI reviews the plan tasks of the week before (lib/plan-weekly.ts).
 * Each plan/week is tried at most once per app session, so a failing provider is not called again and again;
 * the plans screen's "Create next week" button is the manual retry. Renders nothing.
 */
export function PlanWeekAuto(): null {
  const { tasks, loading, writesBlocked, mutate } = useTasks();
  const plans = usePlans();
  const { settings } = useSettings();
  const { language } = useLanguage();
  const live = useRef({ plans, settings, language, mutate });
  live.current = { plans, settings, language, mutate };
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const tried = useRef(new Set<string>());
  const running = useRef(false);

  useEffect(() => {
    if (loading || writesBlocked || !plans.ready || plans.locked) return undefined;
    const run = async () => {
      if (running.current) return;
      const { plans: store, settings: current, language: lang, mutate: write } = live.current;
      const ai = current.ai;
      if (!ai.enabled || !ai.model.trim()) return;
      const today = dateKey(new Date());
      const due = store.items.flatMap(plan => {
        if (!plan.auto) return [];
        const start = dueWeek(plan, today);
        return start && !tried.current.has(`${plan.id}:${start}`) ? [{ plan, start }] : [];
      });
      if (!due.length) return;
      running.current = true;
      try {
        const apiKey = await readApiKey();
        if (!apiKey) return;
        for (const { plan, start } of due) {
          tried.current.add(`${plan.id}:${start}`);
          const result = await createWeek(plan, start, tasksRef.current, {
            config: { baseUrl: ai.baseUrl, model: ai.model, apiKey }, language: lang === "vi" ? "vi" : "en",
            preferredStart: current.defaults.startFixed, nowIso: new Date().toISOString(),
            generate: async (config, messages, onText, signal) => ({ content: (await streamCompletion(config, messages, onText, signal, false)).content }),
          });
          if (!result.ok) continue;
          const ids = new Set(result.tasks.map(task => task.id));
          const wrote = await write(list => {
            const fresh = result.tasks.filter(task => !list.some(item => item.id === task.id));
            return fresh.length ? [...list, ...fresh] : list;
          }, { silent: true });
          if (!wrote) continue;
          const saved = await live.current.plans.addWeek(plan.id, result.week);
          if (!saved.ok) await write(list => list.filter(task => !ids.has(task.id)), { silent: true });
        }
      } finally {
        running.current = false;
      }
    };
    void run();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") void run(); });
    return () => subscription.remove();
  }, [loading, writesBlocked, plans.ready, plans.locked]);

  return null;
}
