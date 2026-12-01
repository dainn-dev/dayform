import { describe, expect, test } from "bun:test";
import { expenseToTransaction, expensesView, transactionToExpense } from "./finance-expense-adapter";
import { EMPTY_FINANCE_STATE, type FinanceStateV2, type FinanceTransaction } from "./finance-model";
import type { Expense } from "./expenses";

const STAMP = "2026-12-01T03:00:00.000Z";
const expense: Expense = { id: "e_aaaaaaaa", amount: 45000, date: "2026-12-01", category: "food", note: "Lunch", createdAt: STAMP };
const row = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 45000, date: "2026-12-01", categoryId: "food", accountId: null, sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "", createdAt: STAMP, updatedAt: STAMP, ...over });
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, ...over });

describe("expense adapter", () => {
  test("maps an expense to an unassigned transaction with identical fields and stamps", () => {
    expect(expenseToTransaction(expense)).toEqual(row());
  });

  test("can carry an account when the caller has one", () => {
    expect(expenseToTransaction(expense, "a_aaaaaaaa")).toEqual(row({ accountId: "a_aaaaaaaa" }));
  });

  test("maps only expense transactions back to the legacy shape", () => {
    expect(transactionToExpense(row())).toEqual(expense);
    expect(transactionToExpense(row({ id: "i_aaaaaaaa", type: "income", categoryId: "salary" }))).toBeNull();
    expect(transactionToExpense(row({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" }))).toBeNull();
  });

  test("builds the legacy expense view from only expense rows and custom expense categories", () => {
    const state = stateOf({
      transactions: [row(), row({ id: "i_aaaaaaaa", type: "income", categoryId: "salary" }), row({ id: "e_bbbbbbbb", amount: 1, date: "2026-12-02" })],
      categories: [
        { id: "x_aaaaaaaa", scope: "expense", name: "Pets", archived: false, custom: true },
        { id: "x_bbbbbbbb", scope: "income", name: "Gigs", archived: false, custom: true },
        { id: "food", scope: "expense", name: null, archived: false, custom: false },
      ],
    });
    const view = expensesView(state);
    expect(view.items.map(item => item.id)).toEqual(["e_aaaaaaaa", "e_bbbbbbbb"]);
    expect(view.categories).toEqual([{ id: "x_aaaaaaaa", name: "Pets" }]);
  });

  test("an empty finance state is an empty legacy view", () => {
    expect(expensesView(EMPTY_FINANCE_STATE)).toEqual({ items: [], categories: [] });
  });
});
