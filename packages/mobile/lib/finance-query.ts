import { normalizeText } from "./search";
import type { FinanceTransaction, TransactionType } from "./finance-model";

export type FinanceSort = "date-newest" | "date-oldest" | "amount-high" | "amount-low";
export type FinanceTransactionQuery = { text: string; from: string | null; to: string | null; type: TransactionType | null; accountId: string | null; categoryId: string | null; sort: FinanceSort };

function matchesText(row: FinanceTransaction, text: string): boolean {
  const terms = normalizeText(text).split(" ").filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = normalizeText(`${row.note} ${row.merchant}`);
  return terms.every(term => haystack.includes(term));
}
function matchesAccount(row: FinanceTransaction, id: string): boolean {
  return row.type === "transfer" ? row.sourceAccountId === id || row.destinationAccountId === id : row.accountId === id;
}
function compareRows(a: FinanceTransaction, b: FinanceTransaction, sort: FinanceSort): number {
  if (sort === "amount-high" || sort === "amount-low") {
    const amount = sort === "amount-high" ? b.amount - a.amount : a.amount - b.amount;
    return amount || a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
  }
  const date = sort === "date-newest" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
  return date || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
}

/** Applies all finance filters in one immutable pass, then sorts deterministically. */
export function queryTransactions(rows: readonly FinanceTransaction[], query: FinanceTransactionQuery): FinanceTransaction[] {
  return rows.filter(row =>
    (query.from === null || row.date >= query.from)
    && (query.to === null || row.date <= query.to)
    && (query.type === null || row.type === query.type)
    && (query.accountId === null || matchesAccount(row, query.accountId))
    && (query.categoryId === null || row.categoryId === query.categoryId)
    && matchesText(row, query.text),
  ).sort((a, b) => compareRows(a, b, query.sort));
}
