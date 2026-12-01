import { describe, expect, test } from "bun:test";
import { acknowledgeBudgetThresholds, budgetId, budgetStatus, removeBudget, setBudget } from "./finance-budget";
import { EMPTY_FINANCE_STATE, type FinanceBudget, type FinanceStateV2, type FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const expense = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 30000, date: "2026-12-01", categoryId: "food", accountId: null, sourceAccountId: null, destinationAccountId: null, note: "", merchant: "", createdAt: STAMP, updatedAt: STAMP, ...over });
const budget = (over: Partial<FinanceBudget> = {}): FinanceBudget => ({ id: "b_202612_food", categoryId: "food", month: "2026-12", limit: 100000, thresholds: [80, 100], acknowledged: [], createdAt: STAMP, updatedAt: STAMP, ...over });
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, ...over });
const ok = <T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> => { expect(result.ok).toBe(true); return result as Extract<T, { ok: true }>; };

describe("budget mutations", () => {
  test("creates and edits one budget per expense category/month", () => {
    const created = ok(setBudget(EMPTY_FINANCE_STATE, { categoryId: "food", month: "2026-12", limit: 100000 }, STAMP));
    expect(created.state.budgets).toEqual([budget()]);
    const edited = ok(setBudget({ ...created.state, budgets: [budget({ acknowledged: [80] })] }, { categoryId: "food", month: "2026-12", limit: 200000 }, "later"));
    expect(edited.state.budgets).toEqual([budget({ limit: 200000, acknowledged: [], updatedAt: "later" })]);
    expect(budgetId("x_aaaaaaaa", "2026-12")).toBe("b_202612_x_aaaaaaaa");
  });

  test("keeps acknowledgements when the limit did not change", () => {
    const state = stateOf({ budgets: [budget({ acknowledged: [80] })] });
    expect(ok(setBudget(state, { categoryId: "food", month: "2026-12", limit: 100000 }, "later")).state.budgets[0]).toEqual(budget({ acknowledged: [80], updatedAt: "later" }));
  });

  test("refuses income/unknown/archived categories, invalid month and invalid limit", () => {
    const state = stateOf({ categories: [{ id: "x_income00", scope: "income", name: "Gigs", archived: false, custom: true }, { id: "x_archived", scope: "expense", name: "Old", archived: true, custom: true }] });
    for (const categoryId of ["salary", "x_income00", "gone"]) expect(setBudget(state, { categoryId, month: "2026-12", limit: 1 }, STAMP)).toMatchObject({ ok: false, reason: "invalid-category" });
    expect(setBudget(state, { categoryId: "x_archived", month: "2026-12", limit: 1 }, STAMP)).toMatchObject({ ok: false, reason: "archived" });
    for (const month of ["2026-13", "2026-1", "bad"]) expect(setBudget(state, { categoryId: "food", month, limit: 1 }, STAMP)).toMatchObject({ ok: false, reason: "invalid-date" });
    for (const limit of [0, -1, 1.5, 1_000_000_000_000]) expect(setBudget(state, { categoryId: "food", month: "2026-12", limit }, STAMP)).toMatchObject({ ok: false, reason: "invalid-amount" });
  });

  test("removes a budget and refuses unknown ids", () => {
    expect(ok(removeBudget(stateOf({ budgets: [budget()] }), budget().id)).state.budgets).toEqual([]);
    expect(removeBudget(EMPTY_FINANCE_STATE, "b_unknown")).toEqual({ ok: false, reason: "unknown" });
  });
});

describe("budgetStatus", () => {
  test("sums only expenses in the matching category and month, excluding income/transfers", () => {
    const rows = [expense(), expense({ id: "e_bbbbbbbb", amount: 20000, date: "2026-12-31" }), expense({ id: "e_cccccccc", amount: 90000, date: "2027-01-01" }), expense({ id: "e_dddddddd", amount: 40000, categoryId: "transport" }), expense({ id: "i_aaaaaaaa", type: "income", amount: 50000 }), expense({ id: "t_aaaaaaaa", type: "transfer", amount: 50000, categoryId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" })];
    expect(budgetStatus(stateOf({ transactions: rows }), budget())).toEqual({ spent: 50000, remaining: 50000, utilization: 0.5, crossed: [] });
  });

  test("reports negative remaining and crossed 80/100 thresholds without clipping", () => {
    expect(budgetStatus(stateOf({ transactions: [expense({ amount: 120000 })] }), budget())).toEqual({ spent: 120000, remaining: -20000, utilization: 1.2, crossed: [80, 100] });
    expect(budgetStatus(EMPTY_FINANCE_STATE, budget())).toEqual({ spent: 0, remaining: 100000, utilization: 0, crossed: [] });
  });

  test("does not cross an acknowledged threshold twice and keeps archived category history", () => {
    const state = stateOf({ transactions: [expense({ amount: 90000 })] });
    expect(budgetStatus(state, budget({ acknowledged: [80] })).crossed).toEqual([]);
    const archived = stateOf({ transactions: [expense({ categoryId: "x_old0000", amount: 70000 })], categories: [{ id: "x_old0000", scope: "expense", name: "Old", archived: true, custom: true }] });
    expect(budgetStatus(archived, budget({ id: "b_202612_x_old0000", categoryId: "x_old0000" })).spent).toBe(70000);
  });

  test("acknowledges only newly crossed thresholds and is a no-op after that", () => {
    const state = stateOf({ transactions: [expense({ amount: 120000 })], budgets: [budget({ acknowledged: [80] })] });
    const result = ok(acknowledgeBudgetThresholds(state, budget().id, "later"));
    expect(result.state.budgets[0]).toMatchObject({ acknowledged: [80, 100], updatedAt: "later" });
    expect(acknowledgeBudgetThresholds(result.state, budget().id, "again")).toMatchObject({ ok: true, state: result.state });
  });
});
