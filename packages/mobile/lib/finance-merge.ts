import { MAX_CUSTOM_CATEGORIES } from "./expenses";
import type { LedgerResult } from "./finance-ledger";
import {
  MAX_FINANCE_ACCOUNTS, MAX_FINANCE_STORED_BYTES, MAX_FINANCE_TRANSACTIONS,
  type FinanceCategory, type FinanceStateV2, type FinanceTransaction,
} from "./finance-model";
import { utf8Length } from "./text-size";

const nameKey = (name: string): string => name.trim().toLocaleLowerCase();
const categoryKey = (category: FinanceCategory): string => `${category.scope}:${nameKey(category.name ?? "")}`;
const FALLBACK_CATEGORY: Readonly<Record<FinanceCategory["scope"], string>> = { expense: "other", income: "other-income" };

/** True when the ledger holds anything worth saving: a transaction, an account or a category. */
export function hasFinanceData(state: FinanceStateV2): boolean {
  return state.transactions.length > 0 || state.accounts.length > 0 || state.categories.length > 0;
}

/** Accounts: an incoming id is kept, mapped to the current account of the same name, or dropped (over the limit). */
function mergeAccounts(current: FinanceStateV2, incoming: FinanceStateV2): { accounts: FinanceStateV2["accounts"]; map: Map<string, string | null> } {
  const accounts = [...current.accounts];
  const known = new Set(accounts.map(account => account.id));
  const idByName = new Map(accounts.map(account => [nameKey(account.name), account.id] as const));
  const map = new Map<string, string | null>();
  for (const account of incoming.accounts) {
    if (known.has(account.id)) { map.set(account.id, account.id); continue; }
    const sameName = idByName.get(nameKey(account.name));
    if (sameName !== undefined) { map.set(account.id, sameName); continue; }
    if (accounts.length >= MAX_FINANCE_ACCOUNTS) { map.set(account.id, null); continue; }
    accounts.push(account); known.add(account.id); idByName.set(nameKey(account.name), account.id); map.set(account.id, account.id);
  }
  return { accounts, map };
}

/** Categories: built-ins are added by id, a custom one maps to the current one of the same scope and name, or to Other over the limit. */
function mergeCategories(current: FinanceStateV2, incoming: FinanceStateV2): { categories: FinanceCategory[]; map: Map<string, string> } {
  const categories = [...current.categories];
  const known = new Set(categories.map(category => category.id));
  const idByKey = new Map(categories.filter(category => category.name !== null).map(category => [categoryKey(category), category.id] as const));
  const customCount = (scope: FinanceCategory["scope"]): number => categories.filter(category => category.custom && category.scope === scope).length;
  const map = new Map<string, string>();
  for (const category of incoming.categories) {
    if (known.has(category.id)) continue;
    if (!category.custom) { categories.push(category); known.add(category.id); continue; }
    const sameName = idByKey.get(categoryKey(category));
    if (sameName !== undefined) { map.set(category.id, sameName); continue; }
    if (customCount(category.scope) >= MAX_CUSTOM_CATEGORIES) { map.set(category.id, FALLBACK_CATEGORY[category.scope]); continue; }
    categories.push(category); known.add(category.id); idByKey.set(categoryKey(category), category.id);
  }
  return { categories, map };
}

/** The row with its account and category references mapped, or `null` when it cannot be kept (a dropped or merged-together account). */
function remapRow(row: FinanceTransaction, accounts: Map<string, string | null>, categories: Map<string, string>): FinanceTransaction | null {
  const mapAccount = (id: string): string | null => (accounts.has(id) ? (accounts.get(id) ?? null) : id);
  const categoryId = row.categoryId === null ? null : (categories.get(row.categoryId) ?? row.categoryId);
  if (row.type === "transfer") {
    if (row.sourceAccountId === null || row.destinationAccountId === null) return null;
    const sourceAccountId = mapAccount(row.sourceAccountId), destinationAccountId = mapAccount(row.destinationAccountId);
    if (sourceAccountId === null || destinationAccountId === null || sourceAccountId === destinationAccountId) return null;
    return { ...row, sourceAccountId, destinationAccountId, categoryId };
  }
  if (row.accountId === null) return { ...row, categoryId };
  const accountId = mapAccount(row.accountId);
  return accountId === null ? null : { ...row, accountId, categoryId };
}

/**
 * merge: keep everything current and add what is new by id; replace: the incoming state. The current state is returned (same
 * reference) when a merge adds nothing, so a store treats it as a no-op. Nothing is recategorised or reassigned silently:
 * a row that cannot keep its account is skipped, and a category over the limit falls back to Other.
 */
export function mergeFinanceState(current: FinanceStateV2, incoming: FinanceStateV2, mode: "merge" | "replace"): FinanceStateV2 {
  if (mode === "replace") return incoming;
  const accounts = mergeAccounts(current, incoming);
  const categories = mergeCategories(current, incoming);
  const known = new Set(current.transactions.map(row => row.id));
  const added: FinanceTransaction[] = [];
  for (const row of incoming.transactions) {
    if (known.has(row.id)) continue;
    if (current.transactions.length + added.length >= MAX_FINANCE_TRANSACTIONS) break;
    const mapped = remapRow(row, accounts.map, categories.map);
    if (mapped === null) continue;
    known.add(row.id); added.push(mapped);
  }
  const budgetPeriods = new Set(current.budgets.map(budget => `${budget.month}:${budget.categoryId}`));
  const addedBudgets = incoming.budgets.flatMap(budget => {
    const categoryId = categories.map.get(budget.categoryId) ?? budget.categoryId;
    const mapped = categoryId === budget.categoryId ? budget : { ...budget, categoryId };
    const key = `${mapped.month}:${mapped.categoryId}`;
    if (budgetPeriods.has(key)) return [];
    budgetPeriods.add(key); return [mapped];
  });
  const unchanged = added.length === 0 && addedBudgets.length === 0 && accounts.accounts.length === current.accounts.length && categories.categories.length === current.categories.length;
  if (unchanged) return current;
  return { ...current, transactions: [...current.transactions, ...added], accounts: accounts.accounts, categories: categories.categories, budgets: [...current.budgets, ...addedBudgets] };
}

/** `mergeFinanceState`, refused when the result could not be stored (and read back) as one value. */
export function importFinanceState(current: FinanceStateV2, incoming: FinanceStateV2, mode: "merge" | "replace"): LedgerResult {
  const next = mergeFinanceState(current, incoming, mode);
  return utf8Length(JSON.stringify(next)) <= MAX_FINANCE_STORED_BYTES ? { ok: true, state: next } : { ok: false, reason: "limit" };
}
