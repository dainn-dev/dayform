import type { Task } from "./planner";
import type { Plan } from "./plans";

const MAX_INITIALS = 6;
const MAX_PREFIX_LENGTH = 8;
const FALLBACK_PREFIX = "PL";

/** Upper-case ASCII: accents are removed and `đ` becomes `D`, so a Vietnamese title gives a plain prefix. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "D").toUpperCase();
}

/**
 * The short label of a plan: the initials of its title ("Học Devops" -> "HD"). When another plan already has it, letters of
 * the title are added from the end, one at a time ("HDS", then "HDSP"); a number is the last resort.
 */
export function planPrefix(title: string, taken: readonly string[]): string {
  const used = new Set(taken.map(prefix => prefix.toUpperCase()));
  const words = fold(title).split(/\s+/).map(word => word.replace(/[^A-Z0-9]/g, "")).filter(Boolean);
  const base = words.map(word => word[0]).slice(0, MAX_INITIALS).join("") || FALLBACK_PREFIX;
  const fromEnd = [...words.join("")].reverse();
  let candidate = base;
  for (const letter of fromEnd) {
    if (!used.has(candidate)) return candidate;
    if (candidate.length >= MAX_PREFIX_LENGTH) break;
    candidate += letter;
  }
  if (!used.has(candidate)) return candidate;
  for (let n = 2; ; n += 1) {
    const numbered = `${base}${n}`;
    if (!used.has(numbered)) return numbered;
  }
}

export function prefixedTitle(prefix: string | undefined, title: string): string {
  return prefix ? `${prefix}: ${title}` : title;
}

export function assignPlanPrefixes(plans: readonly Plan[]): Plan[] {
  const reserved = plans.flatMap(plan => (plan.prefix ? [plan.prefix] : []));
  const assigned: string[] = [];
  return plans.map(plan => {
    if (plan.prefix) {
      assigned.push(plan.prefix);
      return plan;
    }
    const prefix = planPrefix(plan.title, [...reserved, ...assigned]);
    assigned.push(prefix);
    return { ...plan, prefix };
  });
}

function planIdOfTask(taskId: string): string | null {
  const match = /^plan-(p_[a-z0-9]{8})-\d+:/.exec(taskId);
  return match?.[1] ?? null;
}

export function prefixPlanTasks(tasks: Task[], plans: readonly Plan[]): Task[] {
  const prefixes = new Map(plans.flatMap(plan => (plan.prefix ? [[plan.id, plan.prefix] as const] : [])));
  let changed = false;
  const next = tasks.map(task => {
    const planId = planIdOfTask(task.id);
    const prefix = planId ? prefixes.get(planId) : undefined;
    if (!prefix || task.title.startsWith(`${prefix}: `)) return task;
    changed = true;
    return { ...task, title: prefixedTitle(prefix, task.title) };
  });
  return changed ? next : tasks;
}
