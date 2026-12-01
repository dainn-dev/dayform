import { describe, expect, test } from "bun:test";
import { financeReport, financeRange } from "./finance-report";
import { EMPTY_FINANCE_STATE, type FinanceAccount, type FinanceStateV2, type FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const cash: FinanceAccount = { id: "a_aaaaaaaa", name: "Cash", type: "cash", openingBalance: 100000, archived: false, createdAt: STAMP, updatedAt: STAMP };
const bank: FinanceAccount = { ...cash, id: "a_bbbbbbbb", name: "Bank", type: "bank", openingBalance: 50000 };
const row = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 30000, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "Cafe", createdAt: STAMP, updatedAt: STAMP, ...over });
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, accounts: [cash, bank], ...over });

describe("financeRange", () => {
  test("builds local calendar presets including leap day and year boundaries", () => {
    expect(financeRange("this-month", "2028-02-15")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(financeRange("last-month", "2026-01-10")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(financeRange("last-3-months", "2026-03-31")).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(financeRange("this-year", "2028-05-05")).toEqual({ from: "2028-01-01", to: "2028-12-31" });
    expect(financeRange("custom", "2026-02-01", { from: "2026-02-03", to: "2026-02-20" })).toEqual({ from: "2026-02-03", to: "2026-02-20" });
  });
});

describe("financeReport", () => {
  test("totals cash flow excluding transfers and produces category, trend, account and recent aggregates", () => {
    const state = stateOf({ transactions: [row(), row({ id: "i_aaaaaaaa", type: "income", amount: 100000, categoryId: "salary", date: "2026-12-02" }), row({ id: "t_aaaaaaaa", type: "transfer", amount: 40000, categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", date: "2026-12-03" }), row({ id: "e_bbbbbbbb", amount: 20000, categoryId: "transport", accountId: "a_bbbbbbbb" })] });
    const report = financeReport(state, { from: "2026-12-01", to: "2026-12-03" }, { includeRecent: 3 });
    expect(report).toMatchObject({ income: 100000, expense: 50000, net: 50000, accounts: [{ accountId: "a_aaaaaaaa", balance: 130000 }, { accountId: "a_bbbbbbbb", balance: 70000 }] });
    expect(report.categories).toEqual([{ categoryId: "food", total: 30000 }, { categoryId: "transport", total: 20000 }]);
    expect(report.trend).toEqual([{ date: "2026-12-01", income: 0, expense: 50000 }, { date: "2026-12-02", income: 100000, expense: 0 }]);
    expect(report.recent.map(item => item.id)).toEqual(["t_aaaaaaaa", "i_aaaaaaaa", "e_bbbbbbbb"]);
  });

  test("respects account/type filters and matches either side of a transfer", () => {
    const state = stateOf({ transactions: [row(), row({ id: "i_aaaaaaaa", type: "income", categoryId: "salary", amount: 20 }), row({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" }), row({ id: "e_bbbbbbbb", date: "2027-01-01" })] });
    expect(financeReport(state, { from: "2026-12-01", to: "2026-12-31" }, { accountId: "a_bbbbbbbb" }).transactions.map(item => item.id)).toEqual(["t_aaaaaaaa"]);
    expect(financeReport(state, { from: "2026-12-01", to: "2026-12-31" }, { type: "income" }).income).toBe(20);
  });

  test("empty periods are zeroes; unassigned rows count in spending but not balances", () => {
    expect(financeReport(stateOf(), { from: "2026-11-01", to: "2026-11-30" })).toMatchObject({ income: 0, expense: 0, net: 0, categories: [], trend: [], transactions: [], recent: [] });
    expect(financeReport(stateOf({ transactions: [row({ accountId: null, amount: 40000 })] }), { from: "2026-12-01", to: "2026-12-31" })).toMatchObject({ expense: 40000, accounts: [{ accountId: "a_aaaaaaaa", balance: 100000 }, { accountId: "a_bbbbbbbb", balance: 50000 }] });
  });

  test("safe-integer overflow is unavailable instead of imprecise in totals, categories and trends", () => {
    const rows = Array.from({ length: 9100 }, (_, i) => row({ id: `e_${i.toString(36).padStart(8, "0")}`, amount: 999_999_999_999 }));
    const report = financeReport(stateOf({ transactions: rows }), { from: "2026-12-01", to: "2026-12-31" });
    expect(report).toMatchObject({ expense: null, net: null, categories: [{ categoryId: "food", total: null }], trend: [{ date: "2026-12-01", income: 0, expense: null }] });
  });
});
