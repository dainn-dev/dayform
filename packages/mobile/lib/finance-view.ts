import { monthRange } from "./expenses";
import type { FinanceStateV2, FinanceTransaction } from "./finance-model";

export type FinanceMonthView = { income: number; expense: number; net: number; empty: boolean; transactions: FinanceTransaction[] };
export type TransactionDisplay = { sign: -1 | 0 | 1; account: string | null; archived: boolean; unassigned: boolean };

export function financeMonthView(state: FinanceStateV2, day: string): FinanceMonthView {
  const range = monthRange(day);
  const transactions = state.transactions
    .filter(row => row.date >= range.from && row.date <= range.to)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  let income = 0, expense = 0;
  for (const row of transactions) {
    if (row.type === "income") income += row.amount;
    else if (row.type === "expense") expense += row.amount;
  }
  return { income, expense, net: income - expense, empty: transactions.length === 0, transactions };
}

export function transactionDisplay(state: FinanceStateV2, row: FinanceTransaction): TransactionDisplay {
  if (row.type === "transfer") {
    const source = state.accounts.find(account => account.id === row.sourceAccountId);
    const destination = state.accounts.find(account => account.id === row.destinationAccountId);
    return { sign: 0, account: source !== undefined && destination !== undefined ? `${source.name} → ${destination.name}` : null, archived: source?.archived === true || destination?.archived === true, unassigned: source === undefined || destination === undefined };
  }
  const account = state.accounts.find(candidate => candidate.id === row.accountId);
  return { sign: row.type === "income" ? 1 : -1, account: account?.name ?? null, archived: account?.archived === true, unassigned: account === undefined };
}
