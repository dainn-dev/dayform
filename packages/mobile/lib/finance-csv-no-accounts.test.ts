import { describe, expect, test } from "bun:test";
import { financeTransactionsToCsv } from "./finance-csv";
import { EMPTY_FINANCE_STATE, type FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const row = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 45000, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "Cafe", createdAt: STAMP, updatedAt: STAMP, ...over });
const labels = { currency: "VND" as const, expense: "Expense", income: "Income", unknown: "Unknown", archived: "Archived" };

describe("CSV without accounts", () => {
  test("uses the seven-column header and ignores stored account references", () => {
    const csv = financeTransactionsToCsv({ ...EMPTY_FINANCE_STATE, accounts: [{ id: "a_aaaaaaaa", name: "Wallet", type: "wallet", openingBalance: 0, archived: false, createdAt: STAMP, updatedAt: STAMP }] }, [row()], labels);
    expect(csv).toBe("date,type,amount,currency,category,merchant,note\r\n2026-12-01,Expense,45000,VND,Unknown,Cafe,Lunch\r\n");
    expect(csv).not.toContain("Wallet");
  });

  test("omits a transfer even when the caller passes it explicitly", () => {
    const transfer = row({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" });
    expect(financeTransactionsToCsv(EMPTY_FINANCE_STATE, [transfer], labels)).toBe("date,type,amount,currency,category,merchant,note\r\n");
  });

  test("keeps CRLF, exact decimal text and formula-prefix protection", () => {
    const csv = financeTransactionsToCsv(EMPTY_FINANCE_STATE, [row({ amount: 1250, merchant: " =SUM(A1)", note: "x,y" })], { ...labels, currency: "USD" });
    expect(csv).toContain("12.50,USD");
    expect(csv).toContain("' =SUM(A1)");
    expect(csv).toContain('"x,y"\r\n');
  });
});
