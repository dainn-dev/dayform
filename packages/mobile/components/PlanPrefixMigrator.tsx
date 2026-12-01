import { useEffect, useRef } from "react";
import { assignPlanPrefixes, prefixPlanTasks } from "../lib/plan-prefix";
import { usePlans } from "../lib/plans-context";
import { useTasks } from "../lib/tasks-context";

/** Adds stable plan labels to tasks created before plan prefixes existed. Safe to run again after an interrupted write. */
export function PlanPrefixMigrator(): null {
  const plans = usePlans();
  const { tasks, loading, writesBlocked, mutate } = useTasks();
  const running = useRef(false);

  useEffect(() => {
    if (!plans.ready || plans.locked || loading || writesBlocked || running.current) return;
    const assigned = assignPlanPrefixes(plans.items);
    const plansChanged = assigned.some((plan, index) => plan !== plans.items[index]);
    const nextTasks = prefixPlanTasks(tasks, assigned);
    if (!plansChanged && nextTasks === tasks) return;

    running.current = true;
    void (async () => {
      if (plansChanged) {
        const saved = await plans.replace(assigned);
        if (!saved.ok) return;
      }
      if (nextTasks !== tasks) await mutate(current => prefixPlanTasks(current, assigned), { silent: true, noXp: true });
    })().finally(() => { running.current = false; });
  }, [loading, mutate, plans, tasks, writesBlocked]);

  return null;
}
