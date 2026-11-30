import { DEFAULT_EXPENSES_STATE, parseExpensesText, type ExpensesState } from "./expenses";
import { createJsonStore, type JsonStore } from "./json-store";
import type { KeyValueStorage } from "./task-storage";

export const EXPENSES_KEY = "dayform.expenses.v1";
export const EXPENSES_CORRUPT_PREFIX = "dayform.expenses.corrupt.";

/** The expense ledger with the same safety rules as the other small stores (see lib/json-store.ts). */
export function createExpensesStore(storage: KeyValueStorage): JsonStore<ExpensesState> {
  return createJsonStore(storage, { key: EXPENSES_KEY, corruptPrefix: EXPENSES_CORRUPT_PREFIX, empty: DEFAULT_EXPENSES_STATE, parse: parseExpensesText });
}
