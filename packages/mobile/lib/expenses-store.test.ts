import { describe, expect, test } from "bun:test";
import { addExpense, DEFAULT_EXPENSES_STATE, type Expense } from "./expenses";
import { createExpensesStore, EXPENSES_CORRUPT_PREFIX, EXPENSES_KEY } from "./expenses-store";

const item: Expense = { id: "e_aaaaaaaa", amount: 45000, date: "2026-11-30", category: "food", note: "ăn trưa", createdAt: "2026-11-30T12:00:00.000Z" };

function memory(initial: Record<string, string> = {}, options: { failSet?: boolean; failGet?: boolean } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async getItem(key: string) { if (options.failGet) throw new Error("read"); return data.get(key) ?? null; },
    async setItem(key: string, value: string) { if (options.failSet) throw new Error("write"); data.set(key, value); },
  };
}

describe("expenses store", () => {
  test("loads stored expenses and persists a successful add", async () => {
    const storage = memory({ [EXPENSES_KEY]: JSON.stringify({ ...DEFAULT_EXPENSES_STATE, items: [item] }) });
    const store = createExpensesStore(storage);
    await store.load();
    expect(store.getState()).toMatchObject({ ready: true, locked: false, state: { items: [item] } });
    const second = { ...item, id: "e_bbbbbbbb", amount: 120000 };
    expect(await store.apply(state => addExpense(state, second))).toEqual({ ok: true, id: second.id });
    expect(JSON.parse(storage.data.get(EXPENSES_KEY) as string).items).toHaveLength(2);
  });

  test("failed reads lock writes and failed writes preserve committed state", async () => {
    const locked = createExpensesStore(memory({}, { failGet: true }));
    await locked.load();
    expect(await locked.apply(state => addExpense(state, item))).toEqual({ ok: false, reason: "locked" });
    const failing = createExpensesStore(memory({}, { failSet: true }));
    await failing.load();
    expect(await failing.apply(state => addExpense(state, item))).toEqual({ ok: false, reason: "write-failed" });
    expect(failing.getState()).toMatchObject({ saveError: true, state: DEFAULT_EXPENSES_STATE });
  });

  test("copies corrupt data aside without overwriting the main key", async () => {
    const storage = memory({ [EXPENSES_KEY]: "{broken" });
    const store = createExpensesStore(storage);
    await store.load();
    expect([...storage.data.keys()].some(key => key.startsWith(EXPENSES_CORRUPT_PREFIX))).toBe(true);
    expect(storage.data.get(EXPENSES_KEY)).toBe("{broken");
    expect(store.getState().locked).toBe(false);
  });

  test("duplicate add is idempotent", async () => {
    const storage = memory();
    const store = createExpensesStore(storage);
    await store.load();
    await store.apply(state => addExpense(state, item));
    expect(await store.apply(state => addExpense(state, item))).toEqual({ ok: true, id: item.id });
    expect(store.getState().state.items).toHaveLength(1);
  });
});
