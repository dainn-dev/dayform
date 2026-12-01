import { z } from "zod";
import { dateKey, fromKey } from "./planner";
import { utf8Length } from "./text-size";

export const MAX_EXPENSES = 20_000;
export const MAX_CUSTOM_CATEGORIES = 20;
/**
 * The ledger is one AsyncStorage value. Android can write a value it cannot read back above ~2 MB, so a ledger over this
 * many UTF-8 bytes is treated as invalid (kept aside, writes locked) instead of being stored.
 */
export const MAX_EXPENSES_STORED_BYTES = 1_500_000;
export const MAX_EXPENSE_NOTE = 200;
export const MAX_CUSTOM_CATEGORY_NAME = 40;
export const BUILTIN_EXPENSE_CATEGORIES = ["food", "transport", "home", "shopping", "health", "fun", "other"] as const;
export type BuiltinExpenseCategory = (typeof BUILTIN_EXPENSE_CATEGORIES)[number];
export type ExpenseCategory = { id: string; name: string };
export type Expense = { id: string; amount: number; date: string; category: string; note: string; createdAt: string };
export type ExpensesState = { items: Expense[]; categories: ExpenseCategory[] };
export const DEFAULT_EXPENSES_STATE: ExpensesState = { items: [], categories: [] };

export type ExpenseFailure = "invalid-amount" | "invalid-date" | "invalid-note" | "invalid-id" | "invalid-category" | "invalid-name" | "duplicate-name" | "limit" | "unknown";
export type ExpenseResult = { ok: true; state: ExpensesState; id?: string } | { ok: false; reason: ExpenseFailure };
export type ParsedExpenses = { state: ExpensesState; valid: boolean; lossy: boolean };
export type MonthRange = { from: string; to: string };
export type DayGroup = { date: string; total: number; items: Expense[] };
export type CategoryTotal = { category: string; total: number };

const EXPENSE_ID = /^e_[a-z0-9]{8}$/;
const CATEGORY_ID = /^x_[a-z0-9]{8}$/;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

const expenseSchema = z.object({
  id: z.string().regex(EXPENSE_ID), amount: z.number().int().min(1).max(999_999_999_999),
  date: z.string().regex(DATE_KEY).refine(value => dateKey(fromKey(value)) === value),
  category: z.string().min(1).max(40), note: z.string().max(MAX_EXPENSE_NOTE), createdAt: z.string().min(1).max(40),
});
const categorySchema = z.object({ id: z.string().regex(CATEGORY_ID), name: z.string().trim().min(1).max(MAX_CUSTOM_CATEGORY_NAME) });
const BUILTIN_IDS = new Set<string>(BUILTIN_EXPENSE_CATEGORIES);

export function generateExpenseId(random: () => number = Math.random): string {
  let id = "e_";
  for (let index = 0; index < 8; index += 1) id += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(random() * ALPHABET.length))];
  return id;
}
export function generateExpenseCategoryId(random: () => number = Math.random): string {
  let id = "x_";
  for (let index = 0; index < 8; index += 1) id += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(random() * ALPHABET.length))];
  return id;
}

function validDate(value: string): boolean { return DATE_KEY.test(value) && dateKey(fromKey(value)) === value; }

/** True when the whole ledger, as one stored value, is within `MAX_EXPENSES_STORED_BYTES`. */
function fitsStorage(state: ExpensesState): boolean {
  return utf8Length(JSON.stringify(state)) <= MAX_EXPENSES_STORED_BYTES;
}

/** True when the ledger holds anything worth saving: an expense or a custom category. */
export function hasExpensesData(state: ExpensesState): boolean {
  return state.items.length > 0 || state.categories.length > 0;
}

/**
 * merge: keep every current expense and category, and add the file's new ones (by id) while there is room; a new category
 * is skipped when another one already has its name. replace: the file's ledger. The current state is returned (same
 * reference) when a merge adds nothing, so a store can treat it as a no-op.
 */
export function mergeExpensesState(current: ExpensesState, incoming: ExpensesState, mode: "merge" | "replace"): ExpensesState {
  if (mode === "replace") return incoming;
  const knownItems = new Set(current.items.map(item => item.id));
  const knownIds = new Set(current.categories.map(category => category.id));
  const idByName = new Map(current.categories.map(category => [category.name.toLocaleLowerCase(), category.id]));
  // An incoming category id that ends up under another id (same name) or nowhere (over the limit) is remapped, so its rows
  // follow the category they belong to instead of falling back to "Other" unnoticed.
  const remap = new Map<string, string>();
  const addedCategories: ExpenseCategory[] = [];
  for (const category of incoming.categories) {
    const nameKey = category.name.toLocaleLowerCase();
    if (knownIds.has(category.id) || BUILTIN_IDS.has(category.id)) continue;
    const sameName = idByName.get(nameKey);
    if (sameName !== undefined) { remap.set(category.id, sameName); continue; }
    if (current.categories.length + addedCategories.length >= MAX_CUSTOM_CATEGORIES) { remap.set(category.id, "other"); continue; }
    knownIds.add(category.id); idByName.set(nameKey, category.id); addedCategories.push(category);
  }
  const addedItems = incoming.items
    .filter(item => !knownItems.has(item.id))
    .slice(0, Math.max(0, MAX_EXPENSES - current.items.length))
    .map(item => (remap.has(item.category) ? { ...item, category: remap.get(item.category) as string } : item));
  if (addedItems.length === 0 && addedCategories.length === 0) return current;
  return { items: [...current.items, ...addedItems], categories: [...current.categories, ...addedCategories] };
}

export function parseExpensesText(text: string): ParsedExpenses {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { state: DEFAULT_EXPENSES_STATE, valid: false, lossy: true }; }
  return parseExpensesValue(raw);
}

/** Validates an already parsed value (a stored ledger or the `expenses` object of a backup). Never throws. */
export function parseExpensesValue(raw: unknown): ParsedExpenses {
  if (typeof raw !== "object" || raw === null) return { state: DEFAULT_EXPENSES_STATE, valid: false, lossy: true };
  const record = raw as { items?: unknown; categories?: unknown };
  if (!Array.isArray(record.items) || !Array.isArray(record.categories) || record.items.length > MAX_EXPENSES || record.categories.length > MAX_CUSTOM_CATEGORIES) {
    return { state: DEFAULT_EXPENSES_STATE, valid: false, lossy: true };
  }
  const categoryIds = new Set<string>();
  const categoryNames = new Set<string>();
  const categories: ExpenseCategory[] = [];
  for (const value of record.categories) {
    const parsed = categorySchema.safeParse(value);
    if (!parsed.success) continue;
    const nameKey = parsed.data.name.toLocaleLowerCase();
    if (categoryIds.has(parsed.data.id) || categoryNames.has(nameKey)) continue;
    categoryIds.add(parsed.data.id); categoryNames.add(nameKey); categories.push(parsed.data);
  }
  const ids = new Set<string>();
  const items: Expense[] = [];
  for (const value of record.items) {
    const parsed = expenseSchema.safeParse(value);
    if (!parsed.success || ids.has(parsed.data.id)) continue;
    ids.add(parsed.data.id); items.push(parsed.data);
  }
  if (utf8Length(JSON.stringify({ items, categories })) > MAX_EXPENSES_STORED_BYTES) return { state: DEFAULT_EXPENSES_STATE, valid: false, lossy: true };
  return { state: { items, categories }, valid: true, lossy: items.length !== record.items.length || categories.length !== record.categories.length };
}

export function addExpense(state: ExpensesState, expense: Expense): ExpenseResult {
  if (!EXPENSE_ID.test(expense.id)) return { ok: false, reason: "invalid-id" };
  if (!Number.isSafeInteger(expense.amount) || expense.amount < 1 || expense.amount > 999_999_999_999) return { ok: false, reason: "invalid-amount" };
  if (!validDate(expense.date)) return { ok: false, reason: "invalid-date" };
  if (typeof expense.note !== "string" || expense.note.length > MAX_EXPENSE_NOTE) return { ok: false, reason: "invalid-note" };
  if (!expense.category.trim() || expense.category.length > 40) return { ok: false, reason: "invalid-category" };
  if (state.items.some(item => item.id === expense.id)) return { ok: true, state, id: expense.id };
  if (state.items.length >= MAX_EXPENSES) return { ok: false, reason: "limit" };
  const next = { ...state, items: [...state.items, { ...expense }] };
  return fitsStorage(next) ? { ok: true, state: next, id: expense.id } : { ok: false, reason: "limit" };
}

export function updateExpense(state: ExpensesState, id: string, patch: Partial<Omit<Expense, "id" | "createdAt">>): ExpenseResult {
  const current = state.items.find(item => item.id === id);
  if (!current) return { ok: false, reason: "unknown" };
  const next = { ...current, ...patch };
  if (!Number.isSafeInteger(next.amount) || next.amount < 1 || next.amount > 999_999_999_999) return { ok: false, reason: "invalid-amount" };
  if (!validDate(next.date)) return { ok: false, reason: "invalid-date" };
  if (typeof next.note !== "string" || next.note.length > MAX_EXPENSE_NOTE) return { ok: false, reason: "invalid-note" };
  if (!next.category.trim() || next.category.length > 40) return { ok: false, reason: "invalid-category" };
  const updated = { ...state, items: state.items.map(item => item.id === id ? next : item) };
  return fitsStorage(updated) ? { ok: true, state: updated, id } : { ok: false, reason: "limit" };
}

/**
 * Applies the ledger of a backup, recovery copy or snapshot (merge or replace, see `mergeExpensesState`). A result that
 * could not be stored as one value is refused, so a merge of two valid ledgers can never produce one that fails to load.
 */
export function importExpensesState(current: ExpensesState, incoming: ExpensesState, mode: "merge" | "replace"): ExpenseResult {
  const next = mergeExpensesState(current, incoming, mode);
  return fitsStorage(next) ? { ok: true, state: next } : { ok: false, reason: "limit" };
}

export function removeExpense(state: ExpensesState, id: string): ExpenseResult {
  if (!state.items.some(item => item.id === id)) return { ok: false, reason: "unknown" };
  return { ok: true, state: { ...state, items: state.items.filter(item => item.id !== id) } };
}

export function addExpenseCategory(state: ExpensesState, name: string, id: string = generateExpenseCategoryId()): ExpenseResult {
  const clean = name.trim();
  if (!clean || clean.length > MAX_CUSTOM_CATEGORY_NAME) return { ok: false, reason: "invalid-name" };
  if (state.categories.some(category => category.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) return { ok: false, reason: "duplicate-name" };
  if (!CATEGORY_ID.test(id)) return { ok: false, reason: "invalid-id" };
  if (state.categories.some(category => category.id === id) || BUILTIN_IDS.has(id)) return { ok: false, reason: "duplicate-name" };
  if (state.categories.length >= MAX_CUSTOM_CATEGORIES) return { ok: false, reason: "limit" };
  const next = { ...state, categories: [...state.categories, { id, name: clean }] };
  return fitsStorage(next) ? { ok: true, state: next, id } : { ok: false, reason: "limit" };
}

export function renameExpenseCategory(state: ExpensesState, id: string, name: string): ExpenseResult {
  const clean = name.trim();
  if (!clean || clean.length > MAX_CUSTOM_CATEGORY_NAME) return { ok: false, reason: "invalid-name" };
  if (!state.categories.some(category => category.id === id)) return { ok: false, reason: "unknown" };
  if (state.categories.some(category => category.id !== id && category.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) return { ok: false, reason: "duplicate-name" };
  const next = { ...state, categories: state.categories.map(category => category.id === id ? { ...category, name: clean } : category) };
  return fitsStorage(next) ? { ok: true, state: next, id } : { ok: false, reason: "limit" };
}

export function removeExpenseCategory(state: ExpensesState, id: string): ExpenseResult {
  if (!state.categories.some(category => category.id === id)) return { ok: false, reason: "unknown" };
  return { ok: true, state: { ...state, categories: state.categories.filter(category => category.id !== id), items: state.items.map(item => item.category === id ? { ...item, category: "other" } : item) } };
}

export function resolveExpenseCategory(state: ExpensesState, id: string): { id: string; builtin: boolean; name: string | null } {
  if (BUILTIN_IDS.has(id)) return { id, builtin: true, name: null };
  const custom = state.categories.find(category => category.id === id);
  return custom ? { id: custom.id, builtin: false, name: custom.name } : { id: "other", builtin: true, name: null };
}

export function monthRange(day: string): MonthRange {
  if (!validDate(day)) throw new RangeError("Expected a real local date YYYY-MM-DD");
  const [year, month] = day.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  const monthStart = `${day.slice(0, 7)}-01`;
  const monthEnd = `${day.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;
  return { from: monthStart, to: monthEnd };
}

export function monthTotal(items: readonly Expense[], day: string): number {
  const range = monthRange(day);
  return items.reduce((sum, item) => item.date >= range.from && item.date <= range.to ? sum + item.amount : sum, 0);
}

export function totalsByCategory(state: ExpensesState, items: readonly Expense[], day: string): CategoryTotal[] {
  const range = monthRange(day);
  const totals = new Map<string, number>();
  for (const item of items) {
    if (item.date < range.from || item.date > range.to) continue;
    const category = resolveExpenseCategory(state, item.category).id;
    totals.set(category, (totals.get(category) ?? 0) + item.amount);
  }
  return [...totals].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
}

export function groupByDay(items: readonly Expense[]): DayGroup[] {
  const groups = new Map<string, Expense[]>();
  for (const item of items) groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
  return [...groups].map(([date, dayItems]) => {
    const sorted = [...dayItems].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return { date, total: sorted.reduce((sum, item) => sum + item.amount, 0), items: sorted };
  }).sort((a, b) => b.date.localeCompare(a.date));
}
