import type { FinanceTransaction } from "./finance-model";

/** The product shows only money in and out. Stored transfers stay in the ledger but are not part of the experience. */
export function visibleTransactions(rows: readonly FinanceTransaction[]): FinanceTransaction[] {
  return rows.filter(row => row.type !== "transfer");
}
