import { addDays, dateKey, fromKey } from "./planner";
import { groupByDay, monthRange, monthTotal, totalsByCategory, type CategoryTotal, type DayGroup, type Expense, type ExpensesState } from "./expenses";
import { isMoneyAmount, majorToMinor, type Currency } from "./money";

export type ExpenseForm = { amount: string; date: string; category: string; note: string };
export type MonthView = { total: number; categories: CategoryTotal[]; days: DayGroup[]; empty: boolean; share: (categoryTotal: number) => number };

export function shiftMonth(day: string, offset: number): string {
  const date = fromKey(day);
  const target = new Date(date.getFullYear(), date.getMonth() + offset, 1, 12);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-01`;
}

export function monthView(state: ExpensesState, day: string): MonthView {
  const range = monthRange(day);
  const items = state.items.filter(item => item.date >= range.from && item.date <= range.to);
  const categories = totalsByCategory(state, items, day);
  const max = categories.reduce((value, category) => Math.max(value, category.total), 0);
  return { total: monthTotal(items, day), categories, days: groupByDay(items), empty: items.length === 0, share: total => max === 0 ? 0 : Math.max(0, Math.min(1, total / max)) };
}

export function validateExpenseForm(form: ExpenseForm, currency: Currency): "amount" | "date" | "note" | null {
  const amount = majorToMinor(form.amount, currency);
  if (amount === null || !isMoneyAmount(amount)) return "amount";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || dateKey(fromKey(form.date)) !== form.date) return "date";
  if (form.note.length > 200) return "note";
  return null;
}

export function expenseFormToExpense(form: ExpenseForm, currency: Currency, metadata: { id: string; createdAt: string }): Expense | null {
  if (validateExpenseForm(form, currency) !== null) return null;
  const amount = majorToMinor(form.amount, currency);
  return amount === null ? null : { id: metadata.id, amount, date: form.date, category: form.category, note: form.note.trim(), createdAt: metadata.createdAt };
}

export function dateLabel(day: string, locale: string, today: string): string {
  if (day === today) return locale.startsWith("vi") ? "Hôm nay" : "Today";
  if (day === addDays(today, -1)) return locale.startsWith("vi") ? "Hôm qua" : "Yesterday";
  return fromKey(day).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
}
