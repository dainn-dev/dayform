import type { FinanceStateV2, FinanceTransaction } from "./finance-model";
import { visibleTransactions } from "./finance-visible";
import { dateKey, fromKey } from "./planner";

export type ReportPreset = "this-month" | "last-month" | "last-3-months" | "this-year" | "custom";
export type FinanceRange = { from: string; to: string };
export type ReportFilters = { type?: "expense" | "income"; includeRecent?: number };
export type FinanceReport = {
  income: number | null; expense: number | null; net: number | null;
  categories: Array<{ categoryId: string; total: number | null }>; topCategories: Array<{ categoryId: string; total: number | null }>;
  trend: Array<{ date: string; income: number | null; expense: number | null }>; transactions: FinanceTransaction[]; recent: FinanceTransaction[];
};

function monthBounds(day: string, offset: number): FinanceRange {
  const date = fromKey(day); const first = new Date(date.getFullYear(), date.getMonth() + offset, 1, 12); const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12);
  return { from: dateKey(first), to: dateKey(last) };
}
export function financeRange(preset: ReportPreset, today: string, custom?: FinanceRange): FinanceRange {
  if (preset === "custom") return custom ?? { from: today, to: today };
  if (preset === "this-month") return monthBounds(today, 0);
  if (preset === "last-month") return monthBounds(today, -1);
  if (preset === "last-3-months") return { from: monthBounds(today, -2).from, to: monthBounds(today, 0).to };
  return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
}
function safeAdd(total: number | null, amount: number): number | null { if (total === null) return null; const next = total + amount; return Number.isSafeInteger(next) ? next : null; }

export function financeReport(state: FinanceStateV2, range: FinanceRange, filters: ReportFilters = {}): FinanceReport {
  const transactions = visibleTransactions(state.transactions).filter(row => row.date >= range.from && row.date <= range.to
    && (filters.type === undefined || row.type === filters.type))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  let income: number | null = 0, expense: number | null = 0;
  const categories = new Map<string, number | null>(); const trend = new Map<string, { income: number | null; expense: number | null }>();
  for (const row of transactions) {
    if (row.type === "income") income = safeAdd(income, row.amount); else expense = safeAdd(expense, row.amount);
    const day = trend.get(row.date) ?? { income: 0, expense: 0 };
    if (row.type === "income") day.income = safeAdd(day.income, row.amount); else day.expense = safeAdd(day.expense, row.amount);
    trend.set(row.date, day);
    if (row.type === "expense" && row.categoryId !== null) {
      const total = categories.has(row.categoryId) ? (categories.get(row.categoryId) as number | null) : 0;
      categories.set(row.categoryId, safeAdd(total, row.amount));
    }
  }
  const categoryRows = [...categories].map(([categoryId, total]) => ({ categoryId, total })).sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.categoryId.localeCompare(b.categoryId));
  const net = income === null || expense === null || !Number.isSafeInteger(income - expense) ? null : income - expense;
  const trendRows = [...trend].map(([date, totals]) => ({ date, ...totals })).filter(row => row.income !== 0 || row.expense !== 0).sort((a, b) => a.date.localeCompare(b.date));
  return { income, expense, net, categories: categoryRows, topCategories: categoryRows.slice(0, 5), trend: trendRows, transactions, recent: transactions.slice(0, filters.includeRecent ?? 5) };
}
