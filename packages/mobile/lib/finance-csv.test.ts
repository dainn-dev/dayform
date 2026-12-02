import { describe, expect, test } from "bun:test";
import { financeTransactionsToCsv, type FinanceCsvLabels } from "./finance-csv";
import { EMPTY_FINANCE_STATE, type FinanceStateV2, type FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const labels: FinanceCsvLabels = { currency: "EUR", expense: "Expense", income: "Income", unknown: "Unknown", archived: "Archived" };
const tx = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 123450, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "Cafe", createdAt: STAMP, updatedAt: STAMP, ...over });
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, ...over });

describe("financeTransactionsToCsv", () => {
  test("writes RFC 4180 CRLF rows with exact decimal text and no account columns", () => {
    const csv = financeTransactionsToCsv(stateOf({ transactions: [tx()] }), [tx()], labels);
    expect(csv).toBe("date,type,amount,currency,category,merchant,note\r\n2026-12-01,Expense,1234.50,EUR,Unknown,Cafe,Lunch\r\n");
  });

  test("quotes commas, quotes and newlines and keeps Vietnamese text", () => {
    const rows = [tx({ note: "Cà phê, \"sữa\"\nđá", merchant: "Đặng" })];
    const csv = financeTransactionsToCsv(stateOf({ transactions: rows }), rows, labels);
    expect(csv).toContain('"Cà phê, ""sữa""\nđá"');
    expect(csv).toContain("Đặng");
  });

  test("prefixes formula-leading text, even after whitespace or control characters", () => {
    const rows = [tx({ note: "=SUM(A1)", merchant: "\t+cmd" }), tx({ id: "e_bbbbbbbb", note: "  @user", merchant: "-1" })];
    const csv = financeTransactionsToCsv(stateOf({ transactions: rows }), rows, labels);
    expect(csv).toContain("'=SUM(A1)"); expect(csv).toContain("'\t+cmd"); expect(csv).toContain("'  @user"); expect(csv).toContain("'-1");
  });

  test("labels a missing or archived category and hides stored transfers", () => {
    const missing = tx({ categoryId: "x_gone0000", merchant: "", note: "missing" });
    const archived = tx({ id: "e_bbbbbbbb", categoryId: "x_old00000", note: "old" });
    const transfer = tx({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", amount: 1500 });
    const state = stateOf({ categories: [{ id: "x_old00000", scope: "expense", name: "Pets", archived: true, custom: true }], transactions: [missing, archived, transfer] });
    const csv = financeTransactionsToCsv(state, [missing, archived, transfer], labels);
    expect(csv).toContain("Unknown"); expect(csv).toContain("Pets (Archived)"); expect(csv).not.toContain("Transfer"); expect(csv.trim().split("\r\n")).toHaveLength(3);
  });

  test("empty export is only the header and inputs are not mutated", () => {
    expect(financeTransactionsToCsv(EMPTY_FINANCE_STATE, [], labels).split("\r\n")).toEqual(["date,type,amount,currency,category,merchant,note", ""]);
    const rows = [tx()]; const state = stateOf({ transactions: rows }); const before = JSON.stringify([state, rows]); financeTransactionsToCsv(state, rows, labels); expect(JSON.stringify([state, rows])).toBe(before);
  });
});
