import { EMPTY_FINANCE_STATE, type FinanceStateV2 } from "./finance-model";
import { parseFinanceText } from "./finance-migrate";
import { createJsonStore, type JsonStore } from "./json-store";
import { EXPENSES_KEY } from "./expenses-store";
import type { KeyValueStorage } from "./task-storage";

export const FINANCE_KEY = "dayform.finance.v2";
export const FINANCE_CORRUPT_PREFIX = "dayform.finance.corrupt.";

/**
 * A v2 value always wins. Read v1 only when v2 is absent (`null`), never when its read throws or its text is invalid.
 * Writes always go to v2 and the old key is never written or removed, so rollback to an older bundle preserves its ledger.
 */
export function createFinanceStore(storage: KeyValueStorage): JsonStore<FinanceStateV2> {
  const source: KeyValueStorage = {
    async getItem(key) {
      const v2 = await storage.getItem(key);
      if (v2 !== null || key !== FINANCE_KEY) return v2;
      return storage.getItem(EXPENSES_KEY);
    },
    setItem: (key, value) => storage.setItem(key, value),
  };
  return createJsonStore(source, {
    key: FINANCE_KEY,
    corruptPrefix: FINANCE_CORRUPT_PREFIX,
    empty: EMPTY_FINANCE_STATE,
    parse: parseFinanceText,
  });
}
