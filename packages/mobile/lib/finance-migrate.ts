import { parseExpensesValue, type ExpensesState } from "./expenses";
import {
  EMPTY_FINANCE_STATE, FINANCE_VERSION, MAX_FINANCE_STORED_BYTES, parseFinanceState,
  type FinanceCategory, type FinanceStateV2, type FinanceTransaction,
} from "./finance-model";
import { utf8Length } from "./text-size";

export type ParsedFinanceText = { state: FinanceStateV2; valid: boolean; lossy: boolean; migrated: boolean };
const INVALID: ParsedFinanceText = { state: EMPTY_FINANCE_STATE, valid: false, lossy: true, migrated: false };

/**
 * A v1 ledger becomes a v2 state without losing a row: each expense keeps its id, amount, date, category, note and creation
 * time. No account, opening balance or budget is invented, so a migrated expense stays unassigned and counts in spending
 * but not in an account balance. Unknown category ids stay unchanged instead of being recategorised.
 */
export function migrateExpensesToFinance(legacy: ExpensesState): FinanceStateV2 {
  const transactions: FinanceTransaction[] = legacy.items.map(item => ({
    id: item.id, type: "expense", amount: item.amount, date: item.date, categoryId: item.category, accountId: null,
    sourceAccountId: null, destinationAccountId: null, note: item.note, merchant: "", createdAt: item.createdAt, updatedAt: item.createdAt,
  }));
  const categories: FinanceCategory[] = legacy.categories.map(category => ({
    id: category.id, scope: "expense", name: category.name, archived: false, custom: true,
  }));
  return { version: FINANCE_VERSION, transactions, accounts: [], categories, budgets: [] };
}

function isVersioned(raw: unknown): boolean {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw) && "version" in raw;
}

/**
 * Reads `dayform.expenses.v1` in either shape. A v2 value is read as-is; a v1 value is migrated in memory only. Nothing
 * is written back here, so the first successful later mutation is the first write in v2 format. A lossy or invalid read
 * keeps the original storage text eligible for the store's content-addressed safety copy.
 */
export function parseFinanceText(text: string): ParsedFinanceText {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return INVALID; }
  if (isVersioned(raw)) return { ...parseFinanceState(raw), migrated: false };
  const legacy = parseExpensesValue(raw);
  if (!legacy.valid) return INVALID;
  const state = migrateExpensesToFinance(legacy.state);
  const exceedsV2Limit = utf8Length(JSON.stringify(state)) > MAX_FINANCE_STORED_BYTES;
  return { state, valid: true, lossy: legacy.lossy || exceedsV2Limit, migrated: true };
}
