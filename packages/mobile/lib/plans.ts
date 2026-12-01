import { z } from "zod";
import type { Category } from "./planner";

export const MAX_PLANS = 20;
const ID_PATTERN = /^p_[a-z0-9]{8}$/;
const MILESTONE_PATTERN = /^m_[a-z0-9]{8}$/;
const PHASE_PATTERN = /^f_[a-z0-9]{8}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type PlanPhase = { id: string; title: string; outcome: string; startDate: string; endDate: string };
export type PlanMilestone = { id: string; phaseId?: string; title: string; outcome: string; startDate: string; endDate: string };
export type PlanWeek = { start: string; createdAt: string; tasks: number; prevDone?: number; prevTotal?: number; note?: string };
export const MAX_PLAN_WEEKS = 60;
export type Plan = {
  id: string; title: string; level?: string; summary?: string; startDate: string; endDate: string; minutesPerDay: number;
  weekdays: number[]; prefix?: string; category: Category; createdAt: string; phases?: PlanPhase[]; milestones: PlanMilestone[];
  weekly?: boolean; auto?: boolean; weeks?: PlanWeek[];
};
export type PlansState = { items: Plan[] };
export const DEFAULT_PLANS_STATE: PlansState = { items: [] };
export type PlanFailure = "limit" | "unknown" | "invalid";
export type PlanResult = { ok: true; state: PlansState; id?: string } | { ok: false; reason: PlanFailure };

const planSchema = z.object({
  id: z.string().regex(ID_PATTERN), title: z.string().min(1).max(120), level: z.string().max(120).optional(), summary: z.string().max(500).optional(),
  startDate: z.string().regex(DATE_PATTERN), endDate: z.string().regex(DATE_PATTERN),
  minutesPerDay: z.number().int().min(15).max(480), weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  prefix: z.string().min(1).max(8).optional(), category: z.string().min(1).max(40), createdAt: z.string().min(1).max(40),
  phases: z.array(z.object({
    id: z.string().regex(PHASE_PATTERN), title: z.string().min(1).max(120), outcome: z.string().min(1).max(300),
    startDate: z.string().regex(DATE_PATTERN), endDate: z.string().regex(DATE_PATTERN),
  })).max(6).optional(),
  milestones: z.array(z.object({
    id: z.string().regex(MILESTONE_PATTERN), phaseId: z.string().regex(PHASE_PATTERN).optional(), title: z.string().min(1).max(120), outcome: z.string().min(1).max(300),
    startDate: z.string().regex(DATE_PATTERN), endDate: z.string().regex(DATE_PATTERN),
  })).min(1).max(24),
  weekly: z.boolean().optional(), auto: z.boolean().optional(),
  weeks: z.array(z.object({ start: z.string().regex(DATE_PATTERN), createdAt: z.string().min(1).max(40), tasks: z.number().int().min(0).max(500), prevDone: z.number().int().min(0).max(500).optional(), prevTotal: z.number().int().min(0).max(500).optional(), note: z.string().max(600).optional() })).max(MAX_PLAN_WEEKS).optional(),
});

export function parsePlansText(text: string): { state: PlansState; valid: boolean; lossy: boolean } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { state: DEFAULT_PLANS_STATE, valid: false, lossy: true }; }
  const list = typeof raw === "object" && raw !== null && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : null;
  if (!list || list.length > MAX_PLANS) return { state: DEFAULT_PLANS_STATE, valid: false, lossy: true };
  const ids = new Set<string>();
  const items: Plan[] = [];
  for (const record of list) {
    const parsed = planSchema.safeParse(record);
    if (!parsed.success || ids.has(parsed.data.id)) continue;
    ids.add(parsed.data.id);
    items.push(parsed.data);
  }
  return { state: { items }, valid: true, lossy: items.length !== list.length };
}

export function addPlan(state: PlansState, plan: Plan): PlanResult {
  const existing = state.items.find(item => item.id === plan.id);
  if (existing) return { ok: true, state, id: existing.id };
  if (state.items.length >= MAX_PLANS) return { ok: false, reason: "limit" };
  return { ok: true, state: { items: [...state.items, plan] }, id: plan.id };
}

export function replacePlans(state: PlansState, items: readonly Plan[]): PlanResult {
  const next = [...items];
  const unchanged = next.length === state.items.length && next.every((plan, index) => plan === state.items[index]);
  return { ok: true, state: unchanged ? state : { items: next } };
}

export function removePlan(state: PlansState, id: string): PlanResult {
  if (!state.items.some(plan => plan.id === id)) return { ok: false, reason: "unknown" };
  return { ok: true, state: { items: state.items.filter(plan => plan.id !== id) } };
}

export function recordWeek(state: PlansState, planId: string, week: PlanWeek): PlanResult {
  const plan = state.items.find(item => item.id === planId);
  if (!plan) return { ok: false, reason: "unknown" };
  const weeks = plan.weeks ?? [];
  if (weeks.some(item => item.start === week.start)) return { ok: true, state, id: planId };
  if (weeks.length >= MAX_PLAN_WEEKS) return { ok: false, reason: "limit" };
  return { ok: true, state: { items: state.items.map(item => item.id === planId ? { ...item, weeks: [...weeks, week].sort((a, b) => a.start.localeCompare(b.start)) } : item) }, id: planId };
}
export function setPlanAuto(state: PlansState, planId: string, auto: boolean): PlanResult {
  const plan = state.items.find(item => item.id === planId);
  if (!plan) return { ok: false, reason: "unknown" };
  if (!plan.weekly) return { ok: false, reason: "invalid" };
  return { ok: true, state: { items: state.items.map(item => item.id === planId ? { ...item, auto } : item) }, id: planId };
}
