import { describe, expect, test } from "bun:test";
import { visibleTransactions } from "./finance-visible";
import type { FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const row = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 100, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "", merchant: "", createdAt: STAMP, updatedAt: STAMP, ...over });

describe("visibleTransactions", () => {
  test("keeps expense and income with their stored account references but hides transfers", () => {
    const expense = row();
    const income = row({ id: "i_aaaaaaaa", type: "income", categoryId: "salary" });
    const transfer = row({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" });
    const rows = [expense, transfer, income];
    const visible = visibleTransactions(rows);
    expect(visible).toEqual([expense, income]);
    expect(visible.map(item => item.accountId)).toEqual(["a_aaaaaaaa", "a_aaaaaaaa"]);
    expect(rows).toEqual([expense, transfer, income]);
  });

  test("does not mutate its input", () => {
    const rows = [row(), row({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" })];
    const before = JSON.stringify(rows);
    visibleTransactions(rows);
    expect(JSON.stringify(rows)).toBe(before);
  });
});
