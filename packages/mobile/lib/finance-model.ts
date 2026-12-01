import { z } from "zod";
import { BUILTIN_EXPENSE_CATEGORIES, MAX_CUSTOM_CATEGORIES, MAX_EXPENSES_STORED_BYTES } from "./expenses";
import { dateKey, fromKey } from "./planner";
import { utf8Length } from "./text-size";

export const FINANCE_VERSION = 2 as const;
export const MAX_FINANCE_TRANSACTIONS = 20_000;
export const MAX_FINANCE_ACCOUNTS = 100;
export const MAX_FINANCE_CATEGORIES = MAX_CUSTOM_CATEGORIES * 2 + BUILTIN_EXPENSE_CATEGORIES.length + 8;
export const MAX_FINANCE_STORED_BYTES = MAX_EXPENSES_STORED_BYTES;
export const MAX_FINANCE_NOTE = 200;
export const MAX_FINANCE_MERCHANT = 80;
export const MAX_ACCOUNT_NAME = 40;
export const MAX_FINANCE_BUDGETS = 1_200;
export const BUILTIN_INCOME_CATEGORIES = ["salary", "bonus", "freelance", "business", "investment", "refund", "other-income"] as const;
export const FINANCE_ACCOUNT_TYPES = ["cash", "bank", "wallet", "savings", "other"] as const;

export type TransactionType = "expense" | "income" | "transfer";
export type FinanceTransaction = {
  id: string; type: TransactionType; amount: number; date: string; categoryId: string | null; accountId: string | null;
  sourceAccountId: string | null; destinationAccountId: string | null; note: string; merchant: string; createdAt: string; updatedAt: string;
};
export type FinanceAccount = {
  id: string; name: string; type: (typeof FINANCE_ACCOUNT_TYPES)[number]; openingBalance: number; archived: boolean; createdAt: string; updatedAt: string;
};
export type FinanceCategory = { id: string; scope: "expense" | "income"; name: string | null; archived: boolean; custom: boolean };
export type FinanceBudget = {
  id: string; categoryId: string; month: string; limit: number; thresholds: [80, 100]; acknowledged: Array<80 | 100>; createdAt: string; updatedAt: string;
};
export type FinanceStateV2 = {
  version: typeof FINANCE_VERSION; transactions: FinanceTransaction[]; accounts: FinanceAccount[]; categories: FinanceCategory[]; budgets: FinanceBudget[];
};
export type ParsedFinance = { state: FinanceStateV2; valid: boolean; lossy: boolean };

export const EMPTY_FINANCE_STATE: FinanceStateV2 = { version: FINANCE_VERSION, transactions: [], accounts: [], categories: [], budgets: [] };

const ID = /^(?:e|i|t)_[a-z0-9]{8}$/;
const ACCOUNT_ID = /^a_[a-z0-9]{8}$/;
const CUSTOM_CATEGORY_ID = /^x_[a-z0-9]{8}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const BUDGET_ID = /^b_\d{6}_[a-z0-9_-]{1,40}$/;
const BUILTIN_EXPENSES = new Set<string>(BUILTIN_EXPENSE_CATEGORIES);
const BUILTIN_INCOME = new Set<string>(BUILTIN_INCOME_CATEGORIES);

const nullableRef = z.string().min(1).max(40).nullable();
const baseTransaction = z.object({
  id: z.string().regex(ID), type: z.enum(["expense", "income", "transfer"]), amount: z.number().int().min(1).max(999_999_999_999),
  date: z.string().regex(DATE).refine(value => dateKey(fromKey(value)) === value), categoryId: nullableRef, accountId: nullableRef,
  sourceAccountId: nullableRef, destinationAccountId: nullableRef, note: z.string().max(MAX_FINANCE_NOTE), merchant: z.string().max(MAX_FINANCE_MERCHANT),
  createdAt: z.string().min(1).max(40), updatedAt: z.string().min(1).max(40),
});
const accountSchema = z.object({
  id: z.string().regex(ACCOUNT_ID), name: z.string().trim().min(1).max(MAX_ACCOUNT_NAME), type: z.enum(FINANCE_ACCOUNT_TYPES),
  openingBalance: z.number().int().min(0).max(999_999_999_999), archived: z.boolean(), createdAt: z.string().min(1).max(40), updatedAt: z.string().min(1).max(40),
});
const categoryShape = z.object({
  id: z.string().min(1).max(40), scope: z.enum(["expense", "income"]), name: z.string().trim().min(1).max(40).nullable(), archived: z.boolean(), custom: z.boolean(),
});
const budgetShape = z.object({
  id: z.string().regex(BUDGET_ID), categoryId: z.string().min(1).max(40), month: z.string().regex(MONTH),
  limit: z.number().int().min(1).max(999_999_999_999), thresholds: z.tuple([z.literal(80), z.literal(100)]),
  acknowledged: z.array(z.union([z.literal(80), z.literal(100)])).max(10), createdAt: z.string().min(1).max(40), updatedAt: z.string().min(1).max(40),
});

const ID_PREFIX: Readonly<Record<TransactionType, string>> = { expense: "e_", income: "i_", transfer: "t_" };
const isAccountRef = (value: string | null): boolean => value === null || ACCOUNT_ID.test(value);

function validTransaction(row: FinanceTransaction): boolean {
  if (!row.id.startsWith(ID_PREFIX[row.type])) return false;
  if (![row.accountId, row.sourceAccountId, row.destinationAccountId].every(isAccountRef)) return false;
  if (row.type === "transfer") {
    return row.categoryId === null && row.accountId === null && row.sourceAccountId !== null && row.destinationAccountId !== null
      && row.sourceAccountId !== row.destinationAccountId;
  }
  return row.categoryId !== null && row.sourceAccountId === null && row.destinationAccountId === null;
}

function parseTransactions(values: unknown[]): { values: FinanceTransaction[]; lossy: boolean } {
  const seen = new Set<string>();
  const parsed: FinanceTransaction[] = [];
  for (const value of values) {
    const result = baseTransaction.safeParse(value);
    if (!result.success || !validTransaction(result.data) || seen.has(result.data.id)) continue;
    seen.add(result.data.id); parsed.push(result.data);
  }
  return { values: parsed, lossy: parsed.length !== values.length };
}

function parseAccounts(values: unknown[]): { values: FinanceAccount[]; lossy: boolean } {
  const seen = new Set<string>();
  const parsed: FinanceAccount[] = [];
  for (const value of values) {
    const result = accountSchema.safeParse(value);
    if (!result.success || seen.has(result.data.id)) continue;
    seen.add(result.data.id); parsed.push(result.data);
  }
  return { values: parsed, lossy: parsed.length !== values.length };
}

function validCategory(category: FinanceCategory): boolean {
  if (category.custom) return CUSTOM_CATEGORY_ID.test(category.id) && category.name !== null;
  return category.name === null && (category.scope === "expense" ? BUILTIN_EXPENSES.has(category.id) : BUILTIN_INCOME.has(category.id));
}

function parseCategories(values: unknown[]): { values: FinanceCategory[]; lossy: boolean } {
  const ids = new Set<string>();
  const names = new Set<string>();
  const parsed: FinanceCategory[] = [];
  for (const value of values) {
    const result = categoryShape.safeParse(value);
    if (!result.success || !validCategory(result.data) || ids.has(result.data.id)) continue;
    const nameKey = result.data.name === null ? null : `${result.data.scope}:${result.data.name.toLocaleLowerCase()}`;
    if (nameKey !== null && names.has(nameKey)) continue;
    ids.add(result.data.id); if (nameKey !== null) names.add(nameKey); parsed.push(result.data);
  }
  return { values: parsed, lossy: parsed.length !== values.length };
}

function parseBudgets(values: unknown[]): { values: FinanceBudget[]; lossy: boolean } {
  const ids = new Set<string>(), periods = new Set<string>(); const parsed: FinanceBudget[] = []; let normalized = false;
  for (const value of values) {
    const result = budgetShape.safeParse(value);
    if (!result.success || ids.has(result.data.id) || periods.has(`${result.data.month}:${result.data.categoryId}`)) continue;
    const acknowledged = [...new Set(result.data.acknowledged)].sort((a, b) => a - b) as Array<80 | 100>;
    normalized ||= JSON.stringify(acknowledged) !== JSON.stringify(result.data.acknowledged);
    ids.add(result.data.id); periods.add(`${result.data.month}:${result.data.categoryId}`); parsed.push({ ...result.data, acknowledged });
  }
  return { values: parsed, lossy: parsed.length !== values.length || normalized };
}

export function parseFinanceState(raw: unknown): ParsedFinance {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { state: EMPTY_FINANCE_STATE, valid: false, lossy: true };
  const record = raw as Record<string, unknown>;
  if (record.version !== FINANCE_VERSION || !Array.isArray(record.transactions) || !Array.isArray(record.accounts)
    || !Array.isArray(record.categories) || !Array.isArray(record.budgets)) return { state: EMPTY_FINANCE_STATE, valid: false, lossy: true };
  if (record.transactions.length > MAX_FINANCE_TRANSACTIONS || record.accounts.length > MAX_FINANCE_ACCOUNTS
    || record.categories.length > MAX_FINANCE_CATEGORIES || record.budgets.length > MAX_FINANCE_BUDGETS) return { state: EMPTY_FINANCE_STATE, valid: false, lossy: true };
  const transactions = parseTransactions(record.transactions);
  const accounts = parseAccounts(record.accounts);
  const categories = parseCategories(record.categories);
  const budgets = parseBudgets(record.budgets);
  const state: FinanceStateV2 = { version: FINANCE_VERSION, transactions: transactions.values, accounts: accounts.values, categories: categories.values, budgets: budgets.values };
  if (utf8Length(JSON.stringify(state)) > MAX_FINANCE_STORED_BYTES) return { state: EMPTY_FINANCE_STATE, valid: false, lossy: true };
  return { state, valid: true, lossy: transactions.lossy || accounts.lossy || categories.lossy || budgets.lossy };
}
