import { normalizeText, normalizeWithMap } from "./search";
import { addDays } from "./planner";
import { parseQuickAdd } from "./quick-add";
import { MAX_EXPENSE_NOTE, resolveExpenseCategory, type ExpensesState } from "./expenses";
import { matchExpenseCategory, parseExpenseTag } from "./expense-keywords";
import type { Currency } from "./money";

export type ExpenseParseContext = { currency: Currency; now: Date; state: ExpensesState };
export type ExpenseDraft = { amount: number; date: string; category: string; note: string; future: boolean };
export type ExpenseParseResult =
  | { kind: "draft"; amount: number; date: string; category: string; note: string; future: boolean }
  | { kind: "needs-amount"; draft: { date: string; category: string; note: string } }
  | { kind: "wrong-currency"; found: Currency }
  | { kind: "invalid-amount" };

type MoneyMatch = { start: number; end: number; amount: number; currency: Currency | null; explicit: boolean };
const UNIT = "k|nghìn|nghin|ngàn|ngan|triệu|trieu|tr|tỷ|ty|vnd|đ|dong|usd|eur";
const AMOUNT_PATTERN = new RegExp(
  `\\d+(?:tr|ty)\\d+|[$€]\\s*\\d+(?:[.,]\\d+)*|\\d+(?:[.,]\\d+)*\\s*(?:${UNIT})(?![\\p{L}\\p{N}])|\\d{1,3}(?:[.,]\\d{3})+|(?<![\\d/:.,])\\d+(?![\\d/:.,hH]|\\s*(?:h|giờ|gio|am|pm)(?![\\p{L}]))`,
  "giu",
);
const UNIT_MULTIPLIER: Readonly<Record<string, bigint>> = { k: 1_000n, nghin: 1_000n, ngan: 1_000n, tr: 1_000_000n, trieu: 1_000_000n, ty: 1_000_000_000n };
const MAX_AMOUNT_BIG = 999_999_999_999n;

function canonicalNumber(raw: string): string | null {
  const text = raw.trim().replace(/\s+/g, "");
  if (!text) return null;
  const decimalIndex = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  if (decimalIndex >= 0) {
    const fraction = text.slice(decimalIndex + 1);
    if (fraction.length === 1 || fraction.length === 2) return `${text.slice(0, decimalIndex).replace(/[.,]/g, "")}.${fraction}`;
  }
  return text.replace(/[.,]/g, "");
}

function findMoneyMatches(text: string, contextCurrency: Currency): MoneyMatch[] {
  const matches: MoneyMatch[] = [];
  for (const match of text.matchAll(AMOUNT_PATTERN)) {
    if (match.index === undefined) continue;
    const raw = match[0];
    if (/^\d+\s*h$/iu.test(raw) || /^\d{1,2}(?:[.:]\d{2})?$/.test(raw) && /(?:lúc|at|giờ|gio)\s*$/iu.test(text.slice(Math.max(0, match.index - 8), match.index))) continue;
    const before = text[match.index - 1] ?? "";
    const after = text[match.index + raw.length] ?? "";
    if (/\d/.test(before) || /\d/.test(after) || ((before === "/" || before === ":") && /\d/.test(text[match.index - 2] ?? "")) || (after === "/" || after === ":")) continue;
    const symbolCurrency = /^\s*\$/.test(raw) ? "USD" : /^\s*€/.test(raw) ? "EUR" : null;
    const unit = /(usd|eur|vnd|dong|đ)\s*$/iu.exec(raw)?.[1]?.toUpperCase() ?? null;
    const currency = symbolCurrency === "USD" || unit === "USD" ? "USD" : symbolCurrency === "EUR" || unit === "EUR" ? "EUR" : unit === "VND" || unit === "DONG" || unit === "Đ" ? "VND" : null;
    const normalized = normalizeText(raw).replace(/trieu/g, "trieu").replace(/nghin/g, "nghin").replace(/ngan/g, "ngan");
    const inline = /(\d+)(tr|ty)(\d+)$/i.exec(normalized);
    const inlineCurrency = /\d+(tr|ty)\d+(usd|eur|vnd|dong|đ)$/iu.exec(normalized);
    const suffix = Object.keys(UNIT_MULTIPLIER).find(key => normalized.endsWith(key));
    const multiplier = inline ? (inline[2] === "tr" ? 1_000_000n : 1_000_000_000n) : suffix ? UNIT_MULTIPLIER[suffix] : 1n;
    const amountSource = inline ? `${inline[1]}.${inline[3]}` : raw;
    const numberText = canonicalNumber(amountSource.replace(/^\s*[$€]\s*/, "").replace(/\s*(?:k|nghìn|nghin|ngàn|ngan|triệu|trieu|tr|tỷ|ty|vnd|đ|dong|usd|eur)\s*$/iu, ""));
    if (!numberText || !/^\d+(?:\.\d{1,2})?$/.test(numberText)) continue;
    const amountCurrency = currency ?? (multiplier !== 1n || inline ? "VND" : contextCurrency);
    const [wholeText, fractionText = ""] = numberText.split(".");
    const decimalScale = 10n ** BigInt(fractionText.length);
    const decimalNumerator = BigInt(wholeText) * decimalScale + BigInt(fractionText || "0");
    let amount: bigint;
    if (amountCurrency === "VND") {
      const scaled = decimalNumerator * multiplier;
      if (scaled % decimalScale !== 0n) continue;
      amount = scaled / decimalScale;
    } else {
      if (multiplier !== 1n || fractionText.length > 2) continue;
      amount = decimalNumerator * (10n ** BigInt(2 - fractionText.length));
    }
    matches.push({ start: match.index, end: match.index + raw.length, amount: amount < 1n || amount > MAX_AMOUNT_BIG ? -1 : Number(amount), currency: currency ?? (multiplier !== 1n || inline ? "VND" : null), explicit: currency !== null || multiplier !== 1n });
  }
  return matches;
}

function maskSpans(text: string, spans: readonly { start: number; end: number }[]): string {
  const chars = [...text];
  for (const span of spans) for (let index = span.start; index < span.end; index += 1) chars[index] = " ";
  return chars.join("");
}

function removeSpans(text: string, spans: readonly { start: number; end: number }[]): string {
  let result = "";
  let cursor = 0;
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    if (span.start < cursor) continue;
    result += `${text.slice(cursor, span.start)} `;
    cursor = span.end;
  }
  result += text.slice(cursor);
  return result.replace(/\s+/g, " ").replace(/^[\s,.:;!]+|[\s,.:;!?]+$/g, "").trim();
}

const DATE_WORDS = ["hom qua", "yesterday", "hom nay", "today", "ngay mai", "tomorrow"];

/** Spans (in the original text) of whole date words only: "mai" inside "quần mai" or "nay" inside "nayka" stay. */
function wholePhrasePresent(text: string, phrases: readonly string[]): boolean {
  const folded = normalizeText(text);
  return phrases.some(phrase => new RegExp(`(?<![a-z0-9])${phrase}(?![a-z0-9])`, "u").test(folded));
}

function dateWordSpans(text: string): { start: number; end: number }[] {
  const mapped = normalizeWithMap(text);
  const spans: { start: number; end: number }[] = [];
  for (const phrase of DATE_WORDS) {
    const found = new RegExp(`(?<![a-z0-9])${phrase}(?![a-z0-9])`, "u").exec(mapped.text);
    if (!found) continue;
    const start = mapped.starts[found.index];
    const end = mapped.ends[found.index + phrase.length - 1];
    if (start !== undefined && end !== undefined) spans.push({ start, end });
  }
  return spans;
}

function todayKey(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function parseExpense(text: string, context: ExpenseParseContext): ExpenseParseResult | null {
  const source = text.normalize("NFC").trim();
  if (!source) return null;
  const matches = findMoneyMatches(source, context.currency);
  if (matches.length === 0) return null;
  const chosen = matches.find(item => item.explicit) ?? matches[matches.length - 1];
  if (chosen.amount < 0) return { kind: "invalid-amount" };
  if (chosen.currency !== null && chosen.currency !== context.currency) return { kind: "wrong-currency", found: chosen.currency };
  const tag = parseExpenseTag(source, context.state.categories);
  const matchedTag = tag ? { id: tag.id, start: tag.start, end: tag.end } : null;
  const amountMasked = maskSpans(source, matches);
  const category = tag?.id ?? matchExpenseCategory(amountMasked)?.id ?? "other";
  const remainder = removeSpans(source, matches);
  const noteWithoutDate = removeSpans(source, [...matches, ...(matchedTag ? [matchedTag] : [])]);
  const cleanNote = removeSpans(noteWithoutDate, dateWordSpans(noteWithoutDate)).replace(/#\s*/g, " ");
  const note = cleanNote.replace(/\s+/g, " ").trim().slice(0, MAX_EXPENSE_NOTE);
  const quick = parseQuickAdd(remainder.replace(/#([\p{L}\p{N}_-]+)/gu, " "), { now: context.now });
  const yesterday = wholePhrasePresent(remainder, ["hom qua", "yesterday"]);
  const today = todayKey(context.now);
  const noRelativeDate = !wholePhrasePresent(remainder, ["hom qua", "yesterday", "hom nay", "today", "ngay mai", "tomorrow", "thu hai", "thu ba", "thu tu", "thu nam", "thu sau", "thu bay", "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]);
  const date = yesterday ? addDays(today, -1) : noRelativeDate ? today : quick.date ?? today;
  if (!chosen.explicit && context.currency === "VND" && chosen.amount < 1000) return { kind: "needs-amount", draft: { date, category, note } };
  return { kind: "draft", amount: chosen.amount, date, category, note, future: date > todayKey(context.now) };
}

export function displayExpenseCategory(state: ExpensesState, id: string): string {
  return resolveExpenseCategory(state, id).name ?? resolveExpenseCategory(state, id).id;
}
