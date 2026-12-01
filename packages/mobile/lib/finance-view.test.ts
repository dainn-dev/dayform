import { describe, expect, test } from "bun:test";
import { financeMonthView, transactionDisplay } from "./finance-view";
import { EMPTY_FINANCE_STATE, type FinanceAccount, type FinanceStateV2, type FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const cash: FinanceAccount = { id: "a_aaaaaaaa", name: "Cash", type: "cash", openingBalance: 100000, archived: false, createdAt: STAMP, updatedAt: STAMP };
const bank: FinanceAccount = { ...cash, id: "a_bbbbbbbb", name: "Bank", type: "bank", openingBalance: 200000 };
const row = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 30000, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "", createdAt: STAMP, updatedAt: STAMP, ...over });
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, accounts: [cash, bank], ...over });

describe("financeMonthView", () => {
  test("sums income, expense and net for the month, excluding transfers", () => {
    const state = stateOf({ transactions: [
      row(), row({ id: "i_aaaaaaaa", type: "income", amount: 100000, categoryId: "salary" }),
      row({ id: "t_aaaaaaaa", type: "transfer", amount: 40000, categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" }),
      row({ id: "e_bbbbbbbb", date: "2027-01-01", amount: 90000 }),
    ] });
    const view = financeMonthView(state, "2026-12-15");
    expect(view).toMatchObject({ income: 100000, expense: 30000, net: 70000, empty: false });
    expect(view.transactions.map(item => item.id)).toEqual(["t_aaaaaaaa", "i_aaaaaaaa", "e_aaaaaaaa"]);
  });

  test("returns zeroes and empty state for an empty month", () => {
    expect(financeMonthView(stateOf(), "2026-12-15")).toMatchObject({ income: 0, expense: 0, net: 0, empty: true, transactions: [] });
  });
});

describe("transactionDisplay", () => {
  test("marks expense negative, income positive and transfer neutral", () => {
    expect(transactionDisplay(stateOf(), row())).toMatchObject({ sign: -1, account: "Cash", unassigned: false });
    expect(transactionDisplay(stateOf(), row({ id: "i_aaaaaaaa", type: "income", categoryId: "salary" }))).toMatchObject({ sign: 1, account: "Cash" });
    expect(transactionDisplay(stateOf(), row({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" }))).toMatchObject({ sign: 0, account: "Cash → Bank" });
  });

  test("labels unassigned rows and archived accounts", () => {
    expect(transactionDisplay(stateOf(), row({ accountId: null }))).toMatchObject({ account: null, unassigned: true, archived: false });
    expect(transactionDisplay(stateOf({ accounts: [{ ...cash, archived: true }, bank] }), row())).toMatchObject({ account: "Cash", archived: true });
    expect(transactionDisplay(stateOf(), row({ accountId: "a_zzzzzzzz" }))).toMatchObject({ account: null, unassigned: true });
  });
});
