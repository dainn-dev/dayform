import { describe, expect, test } from "bun:test";
import { EMPTY_FINANCE_STATE, type FinanceAccount, type FinanceStateV2, type FinanceTransaction } from "./finance-model";
import { queryTransactions, type FinanceTransactionQuery } from "./finance-query";
import { financeReport } from "./finance-report";
import { financeMonthView, transactionDisplay } from "./finance-view";

const STAMP = "2026-12-01T03:00:00.000Z";
const cash: FinanceAccount = { id: "a_aaaaaaaa", name: "Cash", type: "cash", openingBalance: 100000, archived: false, createdAt: STAMP, updatedAt: STAMP };
const bank: FinanceAccount = { ...cash, id: "a_bbbbbbbb", name: "Bank" };
const row = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 100, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "Cafe", createdAt: STAMP, updatedAt: STAMP, ...over });
const transfer = row({ id: "t_aaaaaaaa", type: "transfer", amount: 999, categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", note: "Move", merchant: "" });
const income = row({ id: "i_aaaaaaaa", type: "income", amount: 300, categoryId: "salary", note: "Pay" });
const state: FinanceStateV2 = { ...EMPTY_FINANCE_STATE, accounts: [cash, bank], transactions: [row(), income, transfer] };
const query = (over: Partial<FinanceTransactionQuery> = {}): FinanceTransactionQuery => ({ text: "", from: null, to: null, type: null, categoryId: null, sort: "date-newest", ...over });

describe("expenses without accounts", () => {
  test("queries never return stored transfers or use account filters", () => {
    expect(queryTransactions(state.transactions, query()).map(item => item.id)).toEqual(["e_aaaaaaaa", "i_aaaaaaaa"]);
    expect(queryTransactions(state.transactions, query({ text: "move" }))).toEqual([]);
  });

  test("month views and reports exclude stored transfers and no longer expose account balances", () => {
    expect(financeMonthView(state, "2026-12-15").transactions.map(item => item.id)).toEqual(["i_aaaaaaaa", "e_aaaaaaaa"]);
    const report = financeReport(state, { from: "2026-12-01", to: "2026-12-31" });
    expect(report).toMatchObject({ income: 300, expense: 100, net: 200 });
    expect(report.recent.map(item => item.id)).toEqual(["i_aaaaaaaa", "e_aaaaaaaa"]);
    expect("accounts" in report).toBe(false);
  });

  test("transaction display keeps only the sign for visible expense and income rows", () => {
    expect(transactionDisplay(row())).toEqual({ sign: -1 });
    expect(transactionDisplay(income)).toEqual({ sign: 1 });
  });
});
