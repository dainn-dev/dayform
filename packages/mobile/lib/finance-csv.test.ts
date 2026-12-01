import { describe, expect, test } from "bun:test";
import { financeTransactionsToCsv, type FinanceCsvLabels } from "./finance-csv";
import { EMPTY_FINANCE_STATE, type FinanceAccount, type FinanceCategory, type FinanceStateV2, type FinanceTransaction } from "./finance-model";

const STAMP = "2026-12-01T03:00:00.000Z";
const account: FinanceAccount = { id: "a_aaaaaaaa", name: "Cash, \"main\"", type: "cash", openingBalance: 100, archived: true, createdAt: STAMP, updatedAt: STAMP };
const category: FinanceCategory = { id: "x_aaaaaaaa", scope: "expense", name: "Thú cưng", archived: true, custom: true };
const tx = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 123450, date: "2026-12-01", categoryId: "x_aaaaaaaa", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Phở, \"ngon\"\r\nở nhà", merchant: "Cửa hàng", createdAt: STAMP, updatedAt: STAMP, ...over });
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, accounts: [account], categories: [category], ...over });
const labels: FinanceCsvLabels = { currency: "EUR", expense: "Expense", income: "Income", transfer: "Transfer", unknown: "Unknown", unassigned: "Unassigned", archived: "Archived" };

describe("financeTransactionsToCsv", () => {
  test("uses CRLF and quotes commas, quotes, Vietnamese and line breaks", () => {
    const csv = financeTransactionsToCsv(stateOf({ transactions: [tx()] }), [tx()], labels);
    expect(csv.split("\r\n")[0]).toBe("date,type,amount,currency,account,source_account,destination_account,category,merchant,note");
    expect(csv).toContain('"Cash, ""main"" (Archived)"'); expect(csv).toContain("Thú cưng (Archived)"); expect(csv).toContain('"Phở, ""ngon""\r\nở nhà"'); expect(csv.endsWith("\r\n")).toBe(true);
  });

  test("formats exact decimal text from integer minor units", () => {
    const rows = [tx({ amount: 1, note: "tiny" }), tx({ id: "e_bbbbbbbb", amount: 999999999999, note: "large" })];
    const csv = financeTransactionsToCsv(stateOf({ transactions: rows }), rows, labels);
    expect(csv).toContain("0.01"); expect(csv).toContain("9999999999.99");
  });

  test("escapes spreadsheet formula-leading fields as plain text", () => {
    const rows = [tx({ note: "=1+1", merchant: "+cmd" }), tx({ id: "e_bbbbbbbb", note: "-2+3", merchant: "@SUM(A1)" }), tx({ id: "e_cccccccc", note: "\u0000=hidden", merchant: "\t+tab" })];
    const csv = financeTransactionsToCsv(stateOf({ transactions: rows }), rows, labels);
    for (const value of ["'=1+1", "'+cmd", "'-2+3", "'@SUM(A1)", "'\u0000=hidden", "'\t+tab"]) expect(csv).toContain(value);
  });

  test("keeps missing references and exports transfers with both account columns", () => {
    const missing = tx({ accountId: "a_gone0000", categoryId: "x_gone0000", merchant: "", note: "missing" });
    const transfer = tx({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", amount: 1500 });
    const state = stateOf({ accounts: [account, { ...account, id: "a_bbbbbbbb", name: "Bank" }], transactions: [missing, transfer] });
    const csv = financeTransactionsToCsv(state, [missing, transfer], labels);
    expect(csv).toContain("Unknown"); expect(csv).toContain("Bank"); expect(csv).toContain("Transfer");
  });

  test("empty export is only header and inputs are not mutated", () => {
    expect(financeTransactionsToCsv(EMPTY_FINANCE_STATE, [], labels).split("\r\n")).toEqual(["date,type,amount,currency,account,source_account,destination_account,category,merchant,note", ""]);
    const rows = [tx()]; const state = stateOf({ transactions: rows }); const before = JSON.stringify([state, rows]); financeTransactionsToCsv(state, rows, labels); expect(JSON.stringify([state, rows])).toBe(before);
  });
});
