import { z } from "zod";
import {
  FINANCE_ACCOUNT_TYPES, MAX_ACCOUNT_NAME, MAX_FINANCE_ACCOUNTS, MAX_FINANCE_MERCHANT, MAX_FINANCE_NOTE, MAX_FINANCE_STORED_BYTES,
  MAX_FINANCE_TRANSACTIONS, type FinanceAccount, type FinanceCategory, type FinanceStateV2, type FinanceTransaction, type TransactionType,
} from "./finance-model";
import { dateKey, fromKey } from "./planner";
import { utf8Length } from "./text-size";

export type LedgerFailure =
  | "invalid-account" | "invalid-id" | "invalid-name" | "duplicate-name" | "invalid-amount" | "invalid-date" | "invalid-text"
  | "invalid-category" | "archived" | "same-account" | "unknown" | "limit";
export type LedgerResult = { ok: true; state: FinanceStateV2; id?: string } | { ok: false; reason: LedgerFailure };
export type AccountInput = { name: string; type: FinanceAccount["type"]; openingBalance: number };
export type AccountPatch = Partial<Pick<FinanceAccount, "name" | "type">>;
export type TransactionPatch = Partial<Pick<FinanceTransaction, "amount" | "date" | "categoryId" | "accountId" | "sourceAccountId" | "destinationAccountId" | "note" | "merchant">>;
export type Balance = { accountId: string; balance: number | null };
type ValidationOptions = { allowUnassigned?: boolean; allowExistingArchived?: boolean };

const ACCOUNT_ID = /^a_[a-z0-9]{8}$/;
const TRANSACTION_ID: Readonly<Record<TransactionType, RegExp>> = { expense: /^e_[a-z0-9]{8}$/, income: /^i_[a-z0-9]{8}$/, transfer: /^t_[a-z0-9]{8}$/ };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MONEY = 999_999_999_999;
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const accountInputSchema = z.object({
  name: z.string().trim().min(1).max(MAX_ACCOUNT_NAME), type: z.enum(FINANCE_ACCOUNT_TYPES), openingBalance: z.number().int().min(0).max(MAX_MONEY),
});

export function generateAccountId(random: () => number = Math.random): string {
  let id = "a_";
  for (let index = 0; index < 8; index += 1) id += ID_ALPHABET[Math.min(ID_ALPHABET.length - 1, Math.floor(random() * ID_ALPHABET.length))];
  return id;
}

const fits = (state: FinanceStateV2): boolean => utf8Length(JSON.stringify(state)) <= MAX_FINANCE_STORED_BYTES;
const findAccount = (state: FinanceStateV2, id: string | null): FinanceAccount | undefined => (id === null ? undefined : state.accounts.find(account => account.id === id));
const findCategory = (state: FinanceStateV2, id: string | null): FinanceCategory | undefined => (id === null ? undefined : state.categories.find(category => category.id === id));
const validDate = (value: string): boolean => DATE.test(value) && dateKey(fromKey(value)) === value;
const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

const BUILTIN_SCOPE: Readonly<Record<string, FinanceCategory["scope"]>> = {
  food: "expense", transport: "expense", home: "expense", shopping: "expense", health: "expense", fun: "expense", other: "expense",
  salary: "income", bonus: "income", freelance: "income", business: "income", investment: "income", refund: "income", "other-income": "income",
};

/** A built-in category is always known; it is only unavailable when the state marks it archived. */
function categoryProblem(state: FinanceStateV2, type: TransactionType, id: string | null): LedgerFailure | null {
  if (type === "transfer") return id === null ? null : "invalid-category";
  if (id === null) return "invalid-category";
  const stored = findCategory(state, id);
  const scope = stored?.scope ?? BUILTIN_SCOPE[id];
  if (scope === undefined || scope !== type) return "invalid-category";
  return stored?.archived === true ? "archived" : null;
}

function accountProblem(state: FinanceStateV2, row: FinanceTransaction, options: ValidationOptions): LedgerFailure | null {
  const usable = (id: string): LedgerFailure | null => {
    if (!ACCOUNT_ID.test(id)) return "invalid-account";
    const account = findAccount(state, id);
    if (account === undefined) return "invalid-account";
    return account.archived && options.allowExistingArchived !== true ? "archived" : null;
  };
  if (row.type === "transfer") {
    if (row.accountId !== null || row.sourceAccountId === null || row.destinationAccountId === null) return "invalid-account";
    if (row.sourceAccountId === row.destinationAccountId) return "same-account";
    return usable(row.sourceAccountId) ?? usable(row.destinationAccountId);
  }
  if (row.sourceAccountId !== null || row.destinationAccountId !== null) return "invalid-account";
  if (row.accountId === null) return options.allowUnassigned === true ? null : "invalid-account";
  return usable(row.accountId);
}

function validateTransaction(state: FinanceStateV2, row: FinanceTransaction, options: ValidationOptions = {}): LedgerFailure | null {
  if (!TRANSACTION_ID[row.type].test(row.id)) return "invalid-id";
  if (!Number.isSafeInteger(row.amount) || row.amount <= 0 || row.amount > MAX_MONEY) return "invalid-amount";
  if (!validDate(row.date)) return "invalid-date";
  if (row.note.length > MAX_FINANCE_NOTE || row.merchant.length > MAX_FINANCE_MERCHANT) return "invalid-text";
  return categoryProblem(state, row.type, row.categoryId) ?? accountProblem(state, row, options);
}

export function addAccount(state: FinanceStateV2, input: AccountInput, now: string, id: string = generateAccountId()): LedgerResult {
  const parsed = accountInputSchema.safeParse(input);
  if (!parsed.success) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length === 0 || name.length > MAX_ACCOUNT_NAME) return { ok: false, reason: "invalid-name" };
    return (FINANCE_ACCOUNT_TYPES as readonly string[]).includes(input.type) ? { ok: false, reason: "invalid-amount" } : { ok: false, reason: "invalid-account" };
  }
  if (!ACCOUNT_ID.test(id)) return { ok: false, reason: "invalid-id" };
  if (state.accounts.some(account => account.id === id || sameName(account.name, parsed.data.name))) return { ok: false, reason: "duplicate-name" };
  if (state.accounts.length >= MAX_FINANCE_ACCOUNTS) return { ok: false, reason: "limit" };
  const account: FinanceAccount = { ...parsed.data, id, archived: false, createdAt: now, updatedAt: now };
  const next = { ...state, accounts: [...state.accounts, account] };
  return fits(next) ? { ok: true, state: next, id } : { ok: false, reason: "limit" };
}

export function updateAccount(state: FinanceStateV2, id: string, patch: AccountPatch, now: string): LedgerResult {
  const current = findAccount(state, id);
  if (current === undefined) return { ok: false, reason: "unknown" };
  const parsed = accountInputSchema.safeParse({ name: patch.name ?? current.name, type: patch.type ?? current.type, openingBalance: current.openingBalance });
  if (!parsed.success) return { ok: false, reason: (patch.name ?? current.name).trim().length === 0 ? "invalid-name" : "invalid-account" };
  if (state.accounts.some(account => account.id !== id && sameName(account.name, parsed.data.name))) return { ok: false, reason: "duplicate-name" };
  const updated: FinanceAccount = { ...current, name: parsed.data.name, type: parsed.data.type, updatedAt: now };
  const next = { ...state, accounts: state.accounts.map(account => (account.id === id ? updated : account)) };
  return fits(next) ? { ok: true, state: next, id } : { ok: false, reason: "limit" };
}

export function archiveAccount(state: FinanceStateV2, id: string, now: string): LedgerResult {
  if (findAccount(state, id) === undefined) return { ok: false, reason: "unknown" };
  return { ok: true, state: { ...state, accounts: state.accounts.map(account => (account.id === id ? { ...account, archived: true, updatedAt: now } : account)) }, id };
}

export function addTransaction(state: FinanceStateV2, row: FinanceTransaction, options: { allowUnassigned?: boolean } = {}): LedgerResult {
  if (state.transactions.some(transaction => transaction.id === row.id)) return { ok: true, state, id: row.id };
  const problem = validateTransaction(state, row, options);
  if (problem !== null) return { ok: false, reason: problem };
  if (state.transactions.length >= MAX_FINANCE_TRANSACTIONS) return { ok: false, reason: "limit" };
  const next = { ...state, transactions: [...state.transactions, { ...row }] };
  return fits(next) ? { ok: true, state: next, id: row.id } : { ok: false, reason: "limit" };
}

/** A built-in category of the row's own scope, so an unchanged (possibly archived or removed) reference still validates the rest of the row. */
function unchangedCategoryProbe(type: FinanceTransaction["type"]): string | null {
  if (type === "transfer") return null;
  return type === "income" ? "other-income" : "other";
}

/**
 * The replacement row is validated as a whole. A row may keep an archived account, an archived category or a category that
 * no longer exists when its reference is unchanged (history is never rewritten); a changed reference must be usable.
 */
export function updateTransaction(state: FinanceStateV2, id: string, patch: TransactionPatch, now: string): LedgerResult {
  const current = state.transactions.find(transaction => transaction.id === id);
  if (current === undefined) return { ok: false, reason: "unknown" };
  const row: FinanceTransaction = { ...current, ...patch, id: current.id, type: current.type, createdAt: current.createdAt, updatedAt: now };
  const keepsCategory = row.categoryId === current.categoryId;
  const keepsAccounts = row.accountId === current.accountId && row.sourceAccountId === current.sourceAccountId && row.destinationAccountId === current.destinationAccountId;
  const probe = keepsCategory ? { ...row, categoryId: unchangedCategoryProbe(row.type) } : row;
  const problem = validateTransaction(state, probe, { allowUnassigned: current.type !== "transfer" && current.accountId === null, allowExistingArchived: keepsAccounts });
  if (problem !== null) return { ok: false, reason: problem };
  const next = { ...state, transactions: state.transactions.map(transaction => (transaction.id === id ? row : transaction)) };
  return fits(next) ? { ok: true, state: next, id } : { ok: false, reason: "limit" };
}

export function removeTransaction(state: FinanceStateV2, id: string): LedgerResult {
  if (!state.transactions.some(transaction => transaction.id === id)) return { ok: false, reason: "unknown" };
  return { ok: true, state: { ...state, transactions: state.transactions.filter(transaction => transaction.id !== id) }, id };
}

export function transactionEffect(transaction: FinanceTransaction, accountId: string): number {
  if (transaction.type === "transfer") {
    if (transaction.sourceAccountId === accountId) return -transaction.amount;
    return transaction.destinationAccountId === accountId ? transaction.amount : 0;
  }
  if (transaction.accountId !== accountId) return 0;
  return transaction.type === "income" ? transaction.amount : -transaction.amount;
}

/** `null` for an unknown account, or when the running total leaves the exactly representable integer range. */
export function accountBalance(state: FinanceStateV2, accountId: string): number | null {
  const account = findAccount(state, accountId);
  if (account === undefined) return null;
  let balance = account.openingBalance;
  for (const row of state.transactions) {
    balance += transactionEffect(row, accountId);
    if (!Number.isSafeInteger(balance)) return null;
  }
  return balance;
}

export function accountBalances(state: FinanceStateV2): Balance[] {
  return state.accounts.map(account => ({ accountId: account.id, balance: accountBalance(state, account.id) }));
}
