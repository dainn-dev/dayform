import type { Currency } from "./money";
import type { FinanceStateV2, FinanceTransaction } from "./finance-model";

export type FinanceCsvLabels = { currency: Currency; expense: string; income: string; transfer: string; unknown: string; unassigned: string; archived: string };
const HEADER = ["date", "type", "amount", "currency", "account", "source_account", "destination_account", "category", "merchant", "note"] as const;
function escapeField(value: string): string {
  let index = 0;
  while (index < value.length && (value.charCodeAt(index) <= 32 || value[index].trim() === "")) index += 1;
  const first = value[index]; const safe = first === "=" || first === "+" || first === "-" || first === "@" ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function exactAmount(amount: number, currency: Currency): string {
  const digits = currency === "VND" ? 0 : 2; const scale = digits === 0 ? 1 : 100; const whole = Math.trunc(amount / scale); const fraction = amount % scale;
  const integer = String(whole);
  if (digits === 0) return integer;
  // CSV uses a locale-independent dot decimal so the same file remains machine-readable everywhere.
  return `${integer}.${String(fraction).padStart(digits, "0")}`;
}
function accountName(state: FinanceStateV2, id: string | null, labels: FinanceCsvLabels): string {
  if (id === null) return labels.unassigned; const account = state.accounts.find(row => row.id === id);
  return account === undefined ? labels.unknown : `${account.name}${account.archived ? ` (${labels.archived})` : ""}`;
}
function categoryName(state: FinanceStateV2, id: string | null, labels: FinanceCsvLabels): string {
  if (id === null) return ""; const category = state.categories.find(row => row.id === id);
  return category === undefined ? labels.unknown : `${category.name ?? category.id}${category.archived ? ` (${labels.archived})` : ""}`;
}
function record(state: FinanceStateV2, row: FinanceTransaction, labels: FinanceCsvLabels): string[] {
  const transfer = row.type === "transfer"; const type = row.type === "expense" ? labels.expense : row.type === "income" ? labels.income : labels.transfer;
  return [row.date, type, exactAmount(row.amount, labels.currency), labels.currency, transfer ? "" : accountName(state, row.accountId, labels), transfer ? accountName(state, row.sourceAccountId, labels) : "", transfer ? accountName(state, row.destinationAccountId, labels) : "", categoryName(state, row.categoryId, labels), row.merchant, row.note];
}

/** RFC 4180 CSV with CRLF, exact currency text and spreadsheet-formula prefix protection. */
export function financeTransactionsToCsv(state: FinanceStateV2, rows: readonly FinanceTransaction[], labels: FinanceCsvLabels): string {
  return `${[HEADER.map(escapeField).join(","), ...rows.map(row => record(state, row, labels).map(escapeField).join(","))].join("\r\n")}\r\n`;
}
