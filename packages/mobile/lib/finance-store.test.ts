import { describe, expect, test } from "bun:test";
import { addTransaction, updateTransaction } from "./finance-ledger";
import { EMPTY_FINANCE_STATE, type FinanceStateV2, type FinanceTransaction } from "./finance-model";
import { FINANCE_CORRUPT_PREFIX, FINANCE_KEY, createFinanceStore } from "./finance-store";
import { EXPENSES_KEY } from "./expenses-store";
import type { Expense, ExpensesState } from "./expenses";

const STAMP = "2026-12-01T03:00:00.000Z";
const legacyExpense: Expense = { id: "e_aaaaaaaa", amount: 45000, date: "2026-11-30", category: "food", note: "Lunch", createdAt: STAMP };
const legacy: ExpensesState = { items: [legacyExpense], categories: [] };
const v2: FinanceStateV2 = {
  ...EMPTY_FINANCE_STATE,
  transactions: [{ id: "e_bbbbbbbb", type: "expense", amount: 10000, date: "2026-12-01", categoryId: "food", accountId: null,
    sourceAccountId: null, destinationAccountId: null, note: "Tea", merchant: "", createdAt: STAMP, updatedAt: STAMP }],
};

function memory(initial: Record<string, string> = {}, options: { failGet?: string; failSet?: boolean } = {}) {
  const data = new Map(Object.entries(initial));
  const gets: string[] = [], sets: string[] = [];
  return {
    data, gets, sets,
    async getItem(key: string) { gets.push(key); if (options.failGet === key) throw new Error("read"); return data.get(key) ?? null; },
    async setItem(key: string, value: string) { sets.push(key); if (options.failSet) throw new Error("write"); data.set(key, value); },
  };
}

describe("finance store v2 migration", () => {
  test("prefers v2 and never reads v1 when the v2 key exists", async () => {
    const storage = memory({ [FINANCE_KEY]: JSON.stringify(v2), [EXPENSES_KEY]: JSON.stringify(legacy) });
    const store = createFinanceStore(storage);
    await store.load();
    expect(store.getState()).toMatchObject({ state: v2, ready: true, locked: false });
    expect(storage.gets).toEqual([FINANCE_KEY]);
    expect(storage.sets).toEqual([]);
  });

  test("loads v1 into memory when v2 is absent without writing or deleting either key", async () => {
    const storage = memory({ [EXPENSES_KEY]: JSON.stringify(legacy) });
    const store = createFinanceStore(storage);
    await store.load();
    expect(store.getState()).toMatchObject({ ready: true, locked: false, state: { transactions: [{ id: "e_aaaaaaaa", accountId: null }] } });
    expect(storage.gets).toEqual([FINANCE_KEY, EXPENSES_KEY]);
    expect(storage.sets).toEqual([]);
    expect(storage.data.get(EXPENSES_KEY)).toBe(JSON.stringify(legacy));
    expect(storage.data.has(FINANCE_KEY)).toBe(false);
  });

  test("the first mutation writes only v2 and leaves v1 untouched", async () => {
    const legacyText = JSON.stringify(legacy);
    const storage = memory({ [EXPENSES_KEY]: legacyText });
    const store = createFinanceStore(storage);
    await store.load();
    const next: FinanceTransaction = { ...v2.transactions[0], id: "e_cccccccc" };
    expect(await store.apply(state => addTransaction(state, next, { allowUnassigned: true }))).toEqual({ ok: true, id: "e_cccccccc" });
    expect(JSON.parse(storage.data.get(FINANCE_KEY) as string)).toMatchObject({ version: 2, transactions: [{ id: "e_aaaaaaaa" }, { id: "e_cccccccc" }] });
    expect(storage.data.get(EXPENSES_KEY)).toBe(legacyText);
  });

  test("editing a visible expense preserves hidden accounts, its account reference and stored transfers", async () => {
    const account = { id: "a_aaaaaaaa", name: "Wallet", type: "wallet" as const, openingBalance: 0, archived: false, createdAt: STAMP, updatedAt: STAMP };
    const transfer: FinanceTransaction = { id: "t_aaaaaaaa", type: "transfer", amount: 5000, date: "2026-12-01", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", note: "Move", merchant: "", createdAt: STAMP, updatedAt: STAMP };
    const initial: FinanceStateV2 = { ...v2, accounts: [account, { ...account, id: "a_bbbbbbbb", name: "Bank" }], transactions: [{ ...v2.transactions[0], accountId: "a_aaaaaaaa" }, transfer] };
    const storage = memory({ [FINANCE_KEY]: JSON.stringify(initial) });
    const store = createFinanceStore(storage);
    await store.load();
    expect(await store.apply(state => updateTransaction(state, "e_bbbbbbbb", { note: "Changed" }, "2026-12-02T03:00:00.000Z"))).toEqual({ ok: true, id: "e_bbbbbbbb" });
    const saved = JSON.parse(storage.data.get(FINANCE_KEY) as string) as FinanceStateV2;
    expect(saved.accounts).toEqual(initial.accounts);
    expect(saved.transactions.find(row => row.id === "t_aaaaaaaa")).toEqual(transfer);
    expect(saved.transactions.find(row => row.id === "e_bbbbbbbb")).toMatchObject({ note: "Changed", accountId: "a_aaaaaaaa" });
  });

  test("a failed v2 read locks writes and never falls back to v1", async () => {
    const storage = memory({ [EXPENSES_KEY]: JSON.stringify(legacy) }, { failGet: FINANCE_KEY });
    const store = createFinanceStore(storage);
    await store.load();
    expect(store.getState()).toMatchObject({ ready: true, locked: true, state: EMPTY_FINANCE_STATE });
    expect(storage.gets).toEqual([FINANCE_KEY]);
    expect(await store.apply(state => ({ ok: true, state }))).toEqual({ ok: false, reason: "locked" });
  });

  test("corrupt v2 is copied aside and never replaced by v1", async () => {
    const storage = memory({ [FINANCE_KEY]: "{broken", [EXPENSES_KEY]: JSON.stringify(legacy) });
    const store = createFinanceStore(storage);
    await store.load();
    expect(store.getState()).toMatchObject({ ready: true, state: EMPTY_FINANCE_STATE });
    expect(storage.gets).toEqual([FINANCE_KEY]);
    expect([...storage.data.keys()].some(key => key.startsWith(FINANCE_CORRUPT_PREFIX))).toBe(true);
    expect(storage.data.get(FINANCE_KEY)).toBe("{broken");
  });

  test("lossy v1 is copied aside and remains read-only when the safety copy write fails", async () => {
    const bad = JSON.stringify({ items: [legacyExpense, { ...legacyExpense, id: "e_bbbbbbbb", amount: "lots" }], categories: [] });
    const storage = memory({ [EXPENSES_KEY]: bad }, { failSet: true });
    const store = createFinanceStore(storage);
    await store.load();
    expect(store.getState()).toMatchObject({ ready: true, locked: true, state: { transactions: [{ id: "e_aaaaaaaa" }] } });
    expect(storage.data.get(EXPENSES_KEY)).toBe(bad);
  });
});
