import { z } from "zod";
import type { LedgerFailure, LedgerResult } from "./finance-ledger";
import { MAX_FINANCE_BUDGETS, MAX_FINANCE_STORED_BYTES, type FinanceBudget, type FinanceStateV2 } from "./finance-model";
import { utf8Length } from "./text-size";

export type BudgetInput = { categoryId: string; month: string; limit: number };
export type BudgetStatus = { spent: number | null; remaining: number | null; utilization: number | null; crossed: Array<80 | 100> };
const MAX_BUDGET = 999_999_999_999;
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const safeIdPart = (value: string) => value.replace(/[^a-z0-9_-]/gi, "_");
const inputSchema = z.object({ categoryId: z.string().min(1).max(40), month: z.string().regex(MONTH), limit: z.number().int().min(1).max(MAX_BUDGET) });
const withinLimit = (state: FinanceStateV2): boolean => utf8Length(JSON.stringify(state)) <= MAX_FINANCE_STORED_BYTES;

export function budgetId(categoryId: string, month: string): string { return `b_${month.replace("-", "")}_${safeIdPart(categoryId)}`; }

function categoryProblem(state: FinanceStateV2, id: string): LedgerFailure | null {
  const custom = state.categories.find(category => category.id === id);
  if (custom !== undefined) {
    if (custom.scope !== "expense") return "invalid-category";
    return custom.archived ? "archived" : null;
  }
  return ["food", "transport", "home", "shopping", "health", "fun", "other"].includes(id) ? null : "invalid-category";
}

export function budgetStatus(state: FinanceStateV2, budget: FinanceBudget): BudgetStatus {
  let spent = 0;
  for (const row of state.transactions) {
    if (row.type !== "expense" || row.categoryId !== budget.categoryId || !row.date.startsWith(`${budget.month}-`)) continue;
    spent += row.amount;
    if (!Number.isSafeInteger(spent)) return { spent: null, remaining: null, utilization: null, crossed: [] };
  }
  const utilization = spent / budget.limit;
  const crossed = budget.thresholds.filter(threshold => utilization * 100 >= threshold && !budget.acknowledged.includes(threshold));
  return { spent, remaining: budget.limit - spent, utilization, crossed };
}

export function setBudget(state: FinanceStateV2, input: BudgetInput, now: string): LedgerResult {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    if (!MONTH.test(input.month)) return { ok: false, reason: "invalid-date" };
    if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > MAX_BUDGET) return { ok: false, reason: "invalid-amount" };
    return { ok: false, reason: "invalid-category" };
  }
  const problem = categoryProblem(state, input.categoryId);
  if (problem !== null) return { ok: false, reason: problem };
  const id = budgetId(input.categoryId, input.month);
  const existing = state.budgets.find(budget => budget.categoryId === input.categoryId && budget.month === input.month);
  if (existing === undefined && state.budgets.length >= MAX_FINANCE_BUDGETS) return { ok: false, reason: "limit" };
  const nextBudget: FinanceBudget = existing === undefined
    ? { id, ...input, thresholds: [80, 100], acknowledged: [], createdAt: now, updatedAt: now }
    : { ...existing, limit: input.limit, acknowledged: existing.limit === input.limit ? existing.acknowledged : [], updatedAt: now };
  const budgets = existing === undefined ? [...state.budgets, nextBudget] : state.budgets.map(budget => budget.id === existing.id ? nextBudget : budget);
  const next = { ...state, budgets };
  return withinLimit(next) ? { ok: true, state: next, id: nextBudget.id } : { ok: false, reason: "limit" };
}

export function acknowledgeBudgetThresholds(state: FinanceStateV2, id: string, now: string): LedgerResult {
  const current = state.budgets.find(budget => budget.id === id);
  if (current === undefined) return { ok: false, reason: "unknown" };
  const crossed = budgetStatus(state, current).crossed;
  if (crossed.length === 0) return { ok: true, state, id };
  const acknowledged = [...new Set([...current.acknowledged, ...crossed])].sort((a, b) => a - b) as Array<80 | 100>;
  const next = { ...state, budgets: state.budgets.map(budget => budget.id === id ? { ...budget, acknowledged, updatedAt: now } : budget) };
  return withinLimit(next) ? { ok: true, state: next, id } : { ok: false, reason: "limit" };
}

export function removeBudget(state: FinanceStateV2, id: string): LedgerResult {
  if (!state.budgets.some(budget => budget.id === id)) return { ok: false, reason: "unknown" };
  return { ok: true, state: { ...state, budgets: state.budgets.filter(budget => budget.id !== id) }, id };
}
