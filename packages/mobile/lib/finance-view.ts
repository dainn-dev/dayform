import { monthRange } from "./expenses";
import type { FinanceStateV2, FinanceTransaction } from "./finance-model";
import { visibleTransactions } from "./finance-visible";

export type FinanceMonthView = { income: number; expense: number; net: number; empty: boolean; transactions: FinanceTransaction[] };
export type TransactionDisplay = { sign: -1 | 1 };

export function financeMonthView(state: FinanceStateV2, day: string): FinanceMonthView {
  const range = monthRange(day);
  const transactions = visibleTransactions(state.transactions)
    .filter(row => row.date >= range.from && row.date <= range.to)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  let income = 0, expense = 0;
  for (const row of transactions) {
    if (row.type === "income") income += row.amount;
    else if (row.type === "expense") expense += row.amount;
  }
  return { income, expense, net: income - expense, empty: transactions.length === 0, transactions };
}

export function transactionDisplay(row: FinanceTransaction): TransactionDisplay {
  return { sign: row.type === "income" ? 1 : -1 };
}
