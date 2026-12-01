import { budgetStatus } from "./finance-budget";
import type { FinanceStateV2 } from "./finance-model";
import { financeRange, financeReport, type FinanceRange } from "./finance-report";
import { formatMoney, type Currency } from "./money";
import { normalizeText } from "./search";

export type FinanceAnswer = { kind: "answer"; key: string; vars: Record<string, string> } | { kind: "unsupported" };
export const FINANCE_ANSWER_KEYS = [
  "Finance no budget set: {category}.", "Finance budget over: {category}, {amount}.", "Finance budget remaining: {category}, {amount}.",
  "Finance account balance: {account}, {amount}.", "Finance category spending for period: {category}, {amount}.",
  "Finance income for period: {amount}.", "Finance net cash flow for period: {amount}.", "Finance expense for period: {amount}.",
] as const;

const ASKING = /\b(?:bao nhieu|how much|how many|con bao nhieu|remaining|left|co du khong|du khong|the nao|nhu the nao|how am i|how is|am i|can i afford|afford|enough money|enough to|do i have enough|can i pay)\b/u;
const MONEY_WORDS = /\b(?:tien|tai chinh|thu nhap|income|dong tien|cash flow|ngan sach|budget|so du|balance|expense|spending|spend|chi|tieu|finance|finances|money|afford|rent|pay|enough)\b/u;
/** A sentence with a money amount and a spend verb records an expense; it is not a question about the ledger. */
const AMOUNT = /\d\s*(?:k|nghin|ngan|trieu|tr|ty|vnd|dong|usd|eur)?\b|[$€₫]/u;
const BUILTIN_CATEGORIES: ReadonlyArray<readonly [string, string, string]> = [
  ["food", "an uong", "Expense category: Food"], ["transport", "di lai", "Expense category: Transport"], ["home", "nha", "Expense category: Home"],
  ["shopping", "mua sam", "Expense category: Shopping"], ["health", "suc khoe", "Expense category: Health"], ["fun", "giai tri", "Expense category: Fun"],
];

function mentionedCategory(folded: string, state: FinanceStateV2): { id: string; label: string } | null {
  const padded = ` ${folded} `;
  const custom = state.categories.find(category => category.scope === "expense" && category.name !== null && padded.includes(` ${normalizeText(category.name)} `));
  if (custom !== undefined && custom.name !== null) return { id: custom.id, label: custom.name };
  const builtin = BUILTIN_CATEGORIES.find(([, phrase]) => padded.includes(` ${phrase} `));
  return builtin === undefined ? null : { id: builtin[0], label: builtin[2] };
}
function mentionedAccount(folded: string, state: FinanceStateV2) { const padded = ` ${folded} `; return state.accounts.find(account => padded.includes(` ${normalizeText(account.name)} `)); }

/** True for a money, account or budget question; a sentence that records a spend ("ăn trưa 45k") is not a question. */
export function isFinanceQuestion(text: string, state: FinanceStateV2): boolean {
  const folded = normalizeText(text);
  if (AMOUNT.test(folded) && !ASKING.test(folded)) return false;
  const about = MONEY_WORDS.test(folded) || mentionedCategory(folded, state) !== null || mentionedAccount(folded, state) !== undefined;
  return about && ASKING.test(folded);
}

function periodOf(folded: string, today: string): FinanceRange | null {
  if (/\b(?:hom nay|today)\b/u.test(folded)) return { from: today, to: today };
  if (/\b(?:thang truoc|last month)\b/u.test(folded)) return financeRange("last-month", today);
  if (/\b(?:3 thang|last 3 months)\b/u.test(folded)) return financeRange("last-3-months", today);
  if (/\b(?:nam nay|this year)\b/u.test(folded)) return financeRange("this-year", today);
  if (/\b(?:thang nay|this month)\b/u.test(folded)) return financeRange("this-month", today);
  return null;
}
const answer = (key: string, vars: Record<string, string>): FinanceAnswer => ({ kind: "answer", key, vars });

/**
 * Answers a finance question from the stored ledger, on the device. Strings are English dictionary keys with `{placeholders}`;
 * the caller translates the key and fills the values, so user-written names are never looked up in the dictionary.
 * An unrecognised question is `unsupported`: the caller still keeps it local and never forwards it to an AI provider.
 */
export function answerFinanceQuestion(text: string, state: FinanceStateV2, now: Date, currency: Currency, locale = "vi-VN"): FinanceAnswer {
  if (!isFinanceQuestion(text, state)) return { kind: "unsupported" };
  const folded = normalizeText(text);
  const money = (value: number | null): string => (value === null ? "—" : formatMoney(Math.abs(value), currency, locale));
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const category = mentionedCategory(folded, state);

  if (/\b(?:ngan sach|budget)\b/u.test(folded)) {
    if (category === null) return { kind: "unsupported" };
    const range = periodOf(folded, today) ?? financeRange("this-month", today);
    const budget = state.budgets.find(row => row.categoryId === category.id && row.month === range.from.slice(0, 7));
    if (budget === undefined) return answer("Finance no budget set: {category}.", { category: category.label });
    const status = budgetStatus(state, budget);
    if (status.remaining === null) return { kind: "unsupported" };
    return status.remaining < 0
      ? answer("Finance budget over: {category}, {amount}.", { category: category.label, amount: money(status.remaining) })
      : answer("Finance budget remaining: {category}, {amount}.", { category: category.label, amount: money(status.remaining) });
  }
  const account = mentionedAccount(folded, state);
  if (account !== undefined && /\b(?:so du|balance|tai khoan|account)\b/u.test(folded)) {
    const balance = financeReport(state, { from: today, to: today }).accounts.find(row => row.accountId === account.id)?.balance ?? null;
    return answer("Finance account balance: {account}, {amount}.", { account: account.name, amount: money(balance) });
  }
  const range = periodOf(folded, today);
  if (range === null) return { kind: "unsupported" };
  const report = financeReport(state, range);
  if (category !== null) {
    const total = report.categories.find(row => row.categoryId === category.id)?.total ?? 0;
    return answer("Finance category spending for period: {category}, {amount}.", { category: category.label, amount: money(total) });
  }
  if (/\b(?:thu nhap|income)\b/u.test(folded)) return answer("Finance income for period: {amount}.", { amount: money(report.income) });
  if (/\b(?:dong tien|cash flow)\b/u.test(folded)) return answer("Finance net cash flow for period: {amount}.", { amount: money(report.net) });
  if (/\b(?:chi|tieu|expense|spend|spending)\b/u.test(folded)) return answer("Finance expense for period: {amount}.", { amount: money(report.expense) });
  return { kind: "unsupported" };
}
