import { BUILTIN_EXPENSE_CATEGORIES } from "./expenses";
import { BUILTIN_INCOME_CATEGORIES, type FinanceCategory } from "./finance-model";
import { formatMoney, type Currency } from "./money";

const MINUS = "−";
const LABEL_KEYS: Readonly<Record<string, string>> = {
  food: "Expense category: Food", transport: "Expense category: Transport", home: "Expense category: Home", shopping: "Expense category: Shopping",
  health: "Expense category: Health", fun: "Expense category: Fun", other: "Expense category: Other",
  salary: "Salary", bonus: "Bonus", freelance: "Freelance", business: "Business income", investment: "Investment income", refund: "Refund", "other-income": "Other income",
};

/** Every dictionary key a built-in category can show, so a test can require a translation for each. */
export const BUILTIN_CATEGORY_LABEL_KEYS: readonly string[] = Object.values(LABEL_KEYS);

/** A money total with its sign: `formatMoney` only takes non-negative amounts, so a negative one would lose its minus. */
export function signedMoney(value: number | null, currency: Currency, locale: string): string {
  if (value === null) return "—";
  return value < 0 ? `${MINUS}${formatMoney(Math.abs(value), currency, locale)}` : formatMoney(value, currency, locale);
}

/** The dictionary key of a built-in category; any other id reads as "Other", never as a raw id. */
export function categoryLabelKey(id: string): string {
  return LABEL_KEYS[id] ?? LABEL_KEYS.other;
}

/** The category ids a filter offers for a type: built-ins plus the user's active custom ones of that kind. */
export function categoryFilterIds(type: "expense" | "income" | null, categories: readonly FinanceCategory[]): string[] {
  const expense = type !== "income"; const income = type !== "expense";
  const custom = categories.filter(category => category.custom && !category.archived && category.name !== null && (category.scope === "expense" ? expense : income)).map(category => category.id);
  return [...(expense ? BUILTIN_EXPENSE_CATEGORIES : []), ...(income ? BUILTIN_INCOME_CATEGORIES : []), ...custom];
}
