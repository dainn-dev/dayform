import { describe, expect, test } from "bun:test";
import { queryTransactions, type FinanceTransactionQuery } from "./finance-query";
import type { FinanceTransaction } from "./finance-model";

const tx = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 100, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Cà phê sáng", merchant: "Đặng Coffee", createdAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z", ...over });
const all: FinanceTransaction[] = [tx(), tx({ id: "e_bbbbbbbb", amount: 500, date: "2026-12-02", note: "Đi chợ", merchant: "Vinmart", accountId: "a_bbbbbbbb", categoryId: "shopping" }), tx({ id: "i_aaaaaaaa", type: "income", amount: 300, date: "2026-12-03", note: "Lương tháng", merchant: "Công ty", categoryId: "salary" }), tx({ id: "t_aaaaaaaa", type: "transfer", amount: 200, note: "Chuyển tiền", merchant: "", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" }), tx({ id: "e_cccccccc", amount: 100, date: "2026-11-30", note: "Cà phê", merchant: "Cafe" })];
const query = (over: Partial<FinanceTransactionQuery> = {}): FinanceTransactionQuery => ({ text: "", from: null, to: null, type: null, accountId: null, categoryId: null, sort: "date-newest", ...over });
const ids = (rows: FinanceTransaction[]) => rows.map(row => row.id);

describe("queryTransactions", () => {
  test("searches note and merchant accent-insensitively, including đ, with every term required", () => {
    expect(ids(queryTransactions(all, query({ text: "ca phe" })))).toEqual(["e_aaaaaaaa", "e_cccccccc"]);
    expect(ids(queryTransactions(all, query({ text: "dang" })))).toEqual(["e_aaaaaaaa"]);
    expect(ids(queryTransactions(all, query({ text: "coffee ca phe" })))).toEqual(["e_aaaaaaaa"]);
    expect(queryTransactions(all, query({ text: "  " }))).toHaveLength(all.length);
  });

  test("uses inclusive date bounds, including one-sided ranges", () => {
    expect(ids(queryTransactions(all, query({ from: "2026-12-01", to: "2026-12-02", sort: "date-oldest" })))).toEqual(["e_aaaaaaaa", "t_aaaaaaaa", "e_bbbbbbbb"]);
    expect(ids(queryTransactions(all, query({ from: "2026-12-03" })))).toEqual(["i_aaaaaaaa"]);
    expect(ids(queryTransactions(all, query({ to: "2026-11-30" })))).toEqual(["e_cccccccc"]);
  });

  test("filters type/category/account and matches both transfer accounts", () => {
    expect(ids(queryTransactions(all, query({ type: "expense" })))).toEqual(["e_bbbbbbbb", "e_aaaaaaaa", "e_cccccccc"]);
    expect(ids(queryTransactions(all, query({ categoryId: "food" })))).toEqual(["e_aaaaaaaa", "e_cccccccc"]);
    expect(ids(queryTransactions(all, query({ accountId: "a_bbbbbbbb" })))).toEqual(["e_bbbbbbbb", "t_aaaaaaaa"]);
    expect(ids(queryTransactions(all, query({ accountId: "a_aaaaaaaa" })))).toEqual(["i_aaaaaaaa", "e_aaaaaaaa", "t_aaaaaaaa", "e_cccccccc"]);
  });

  test("combines filters and returns empty when none match", () => {
    expect(queryTransactions(all, query({ text: "dang", from: "2026-12-02", type: "expense" }))).toEqual([]);
    expect(ids(queryTransactions(all, query({ from: "2026-12-01", type: "expense", categoryId: "food" })))).toEqual(["e_aaaaaaaa"]);
  });

  test("sorts date and amount deterministically without mutating source", () => {
    const sameDay = [tx({ id: "e_bbbbbbbb", date: "2026-12-02", createdAt: "2026-12-02T09:00:00.000Z" }), tx({ id: "e_aaaaaaaa", date: "2026-12-02", createdAt: "2026-12-02T09:00:00.000Z" }), tx({ id: "e_cccccccc", date: "2026-12-01", createdAt: "2026-12-01T08:00:00.000Z" })];
    expect(ids(queryTransactions(sameDay, query({ sort: "date-newest" })))).toEqual(["e_aaaaaaaa", "e_bbbbbbbb", "e_cccccccc"]);
    expect(ids(queryTransactions(sameDay, query({ sort: "date-oldest" })))).toEqual(["e_cccccccc", "e_aaaaaaaa", "e_bbbbbbbb"]);
    expect(ids(queryTransactions(all, query({ sort: "amount-high" })))).toEqual(["e_bbbbbbbb", "i_aaaaaaaa", "t_aaaaaaaa", "e_cccccccc", "e_aaaaaaaa"]);
    expect(ids(queryTransactions(all, query({ sort: "amount-low" })))).toEqual(["e_cccccccc", "e_aaaaaaaa", "t_aaaaaaaa", "i_aaaaaaaa", "e_bbbbbbbb"]);
    const before = JSON.stringify(all); queryTransactions(all, query({ sort: "amount-high" })); expect(JSON.stringify(all)).toBe(before);
  });
});
