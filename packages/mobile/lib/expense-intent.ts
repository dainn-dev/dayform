import { dateKey } from "./planner";
import { monthRange, monthTotal, resolveExpenseCategory, type ExpensesState } from "./expenses";
import { parseExpense, type ExpenseParseContext, type ExpenseParseResult } from "./expense-parse";
import { categoryFromExpenseText } from "./expense-keywords";
import { normalizeText } from "./search";
import type { Currency } from "./money";

export type ExpenseIntentResult =
  | { kind: "question" }
  | { kind: "record"; draft: Extract<ExpenseParseResult, { kind: "draft" }> }
  | { kind: "needs-amount"; draft: Extract<ExpenseParseResult, { kind: "needs-amount" }>['draft'] }
  | { kind: "wrong-currency"; found: Currency }
  | { kind: "invalid-amount" }
  | { kind: "not-expense" };

export type ExpenseQueryResult = {
  kind: "today-total" | "category-today-total" | "month-total" | "category-month-total";
  amount: number;
  currency: Currency;
  category?: string;
};

const QUESTION_WORDS = /\b(?:bao nhieu|how much|how many|total)\b/u;
const TODAY_WORDS = /\b(?:hom nay|today)\b/u;
const MONTH_WORDS = /\b(?:thang nay|this month)\b/u;
/** Strong money context; intentionally excludes ambiguous words such as "hết", "spend time" and folded "chị". */
const MONEY_QUESTION_WORDS = /\b(?:tien|tieu|chi phi|expense|expenses|money|cost|costs|chi bao nhieu|het bao nhieu|spent|spending)\b|[$€₫]/u;
const SPEND_VERBS = /\b(?:chi|tieu|tra|spent|paid)\b/u;
const CATEGORY_WORDS: ReadonlyArray<readonly [string, string]> = [
  ["food", "an uong"], ["food", "food"], ["transport", "di lai"], ["transport", "transport"],
  ["home", "nha"], ["home", "home"], ["shopping", "mua sam"], ["shopping", "shopping"],
  ["health", "suc khoe"], ["health", "health"], ["fun", "giai tri"], ["fun", "entertainment"],
];
const MONEY_UNITS = /(?:[$€₫]|\b(?:k|nghin|ngan|trieu|tr|ty|vnd|dong|usd|eur)\b)/u;
const DURATION_WORDS = /\d\s*(?:phut|p|gio|h|tieng|min|mins|minute|minutes|hour|hours|hr|hrs)\b/u;

function mentionedCategory(folded: string): string | null {
  return CATEGORY_WORDS.find(([, phrase]) => folded.includes(phrase))?.[0] ?? null;
}

export function expenseQuestion(text: string): boolean {
  const folded = normalizeText(text);
  const category = mentionedCategory(folded);
  return QUESTION_WORDS.test(folded) && (MONEY_QUESTION_WORDS.test(folded) || category !== null);
}

/** True when the text is expense data that must be handled locally even if its store cannot be read. */
export function expenseInputNeedsStore(text: string, context: ExpenseParseContext): boolean {
  if (expenseQuestion(text)) return true;
  return classifyExpenseIntent(text, context).kind !== "not-expense";
}

export function classifyExpenseIntent(text: string, context: ExpenseParseContext): ExpenseIntentResult {
  const folded = normalizeText(text);
  if (expenseQuestion(text)) return { kind: "question" };
  const parsed = parseExpense(text, context);
  if (!parsed) return { kind: "not-expense" };
  switch (parsed.kind) {
    case "draft": return { kind: "record", draft: parsed };
    case "needs-amount": {
      const hasSpendContext = SPEND_VERBS.test(folded) || MONEY_UNITS.test(folded) || categoryFromExpenseText(text) !== null;
      return !hasSpendContext || DURATION_WORDS.test(folded) ? { kind: "not-expense" } : { kind: "needs-amount", draft: parsed.draft };
    }
    case "wrong-currency": return parsed;
    case "invalid-amount": return parsed;
  }
}

export function answerExpenseQuery(text: string, state: ExpensesState, now: Date, currency: Currency = "VND"): ExpenseQueryResult | null {
  if (!expenseQuestion(text)) return null;
  const folded = normalizeText(text);
  const categoryMention = mentionedCategory(folded);
  const today = dateKey(now);
  if (TODAY_WORDS.test(folded)) {
    const category = categoryMention ? resolveExpenseCategory(state, categoryMention).id : null;
    const amount = state.items
      .filter(item => item.date === today && (category === null || resolveExpenseCategory(state, item.category).id === category))
      .reduce((sum, item) => sum + item.amount, 0);
    return category === null ? { kind: "today-total", amount, currency } : { kind: "category-today-total", amount, currency, category };
  }
  if (!MONTH_WORDS.test(folded)) return null;
  if (categoryMention) {
    const category = resolveExpenseCategory(state, categoryMention).id;
    const { from, to } = monthRange(today);
    const amount = state.items
      .filter(item => item.date >= from && item.date <= to && resolveExpenseCategory(state, item.category).id === category)
      .reduce((sum, item) => sum + item.amount, 0);
    return { kind: "category-month-total", amount, currency, category };
  }
  return { kind: "month-total", amount: monthTotal(state.items, today), currency };
}
