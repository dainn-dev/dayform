import { describe, expect, test } from "bun:test";
import { budgetStatus } from "./finance-budget";
import { EMPTY_FINANCE_STATE, type FinanceBudget, type FinanceStateV2, type FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const budget: FinanceBudget = { id: "b_202612_food", categoryId: "food", month: "2026-12", limit: 100000, thresholds: [80, 100], acknowledged: [], createdAt: STAMP, updatedAt: STAMP };
const expense = (id: string): FinanceTransaction => ({ id, type: "expense", amount: 999_999_999_999, date: "2026-12-01", categoryId: "food", accountId: null, sourceAccountId: null, destinationAccountId: null, note: "", merchant: "", createdAt: STAMP, updatedAt: STAMP });

describe("budgetStatus overflow", () => {
  test("returns unavailable totals instead of an unsafe integer", () => {
    const transactions = Array.from({ length: 9100 }, (_, index) => expense(`e_${index.toString(36).padStart(8, "0")}`));
    const state: FinanceStateV2 = { ...EMPTY_FINANCE_STATE, transactions, budgets: [budget] };
    expect(budgetStatus(state, budget)).toEqual({ spent: null, remaining: null, utilization: null, crossed: [] });
  });
});
