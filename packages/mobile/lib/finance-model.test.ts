import { describe, expect, test } from "bun:test";
import {
  BUILTIN_INCOME_CATEGORIES, EMPTY_FINANCE_STATE, FINANCE_VERSION, MAX_FINANCE_ACCOUNTS, MAX_FINANCE_STORED_BYTES,
  MAX_FINANCE_TRANSACTIONS, parseFinanceState, type FinanceAccount, type FinanceStateV2, type FinanceTransaction,
} from "./finance-model";
import { utf8Length } from "./text-size";

const STAMP = "2026-11-30T05:00:00.000Z";
const tx = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({
  id: "e_aaaaaaaa", type: "expense", amount: 45000, date: "2026-11-30", categoryId: "food", accountId: "a_aaaaaaaa",
  sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "", createdAt: STAMP, updatedAt: STAMP, ...over,
});
const transfer = (over: Partial<FinanceTransaction> = {}): FinanceTransaction =>
  tx({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", ...over });
const account = (over: Partial<FinanceAccount> = {}): FinanceAccount => ({
  id: "a_aaaaaaaa", name: "Cash", type: "cash", openingBalance: 100000, archived: false, createdAt: STAMP, updatedAt: STAMP, ...over,
});
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, ...over });

describe("parseFinanceState", () => {
  test("reads a valid v2 state back unchanged", () => {
    const state = stateOf({
      transactions: [tx(), tx({ id: "i_bbbbbbbb", type: "income", categoryId: "salary" }), transfer()],
      accounts: [account(), account({ id: "a_bbbbbbbb", name: "Bank", type: "bank", openingBalance: 0 })],
      categories: [{ id: "x_aaaaaaaa", scope: "expense", name: "Pets", archived: false, custom: true }],
    });
    expect(parseFinanceState(JSON.parse(JSON.stringify(state)))).toEqual({ state, valid: true, lossy: false });
  });

  test("the empty state is version 2 and has stable income categories", () => {
    expect(EMPTY_FINANCE_STATE).toEqual({ version: FINANCE_VERSION, transactions: [], accounts: [], categories: [], budgets: [] });
    expect(BUILTIN_INCOME_CATEGORIES).toContain("salary");
  });

  test("a newer version or broken envelope is invalid", () => {
    for (const value of [{ ...stateOf(), version: 3 }, { version: 2, transactions: "x", accounts: [], categories: [] }, null, []]) {
      expect(parseFinanceState(value).valid).toBe(false);
    }
  });

  test("the id prefix matches the transaction type and every account reference has an account id shape", () => {
    const invalid = [
      tx({ id: "i_aaaaaaaa" }), tx({ id: "t_bbbbbbbb", type: "income", categoryId: "salary" }), transfer({ id: "e_bbbbbbbb" }),
      tx({ accountId: "bad" }), transfer({ sourceAccountId: "bad" }), transfer({ destinationAccountId: "bad" }),
    ];
    expect(parseFinanceState(stateOf({ transactions: invalid })).state.transactions).toEqual([]);
  });

  test("validates the fields that differ by transaction type", () => {
    const invalid = [
      tx({ categoryId: null }), tx({ type: "income", categoryId: null }), tx({ sourceAccountId: "a_aaaaaaaa" }),
      transfer({ categoryId: "food" }), transfer({ accountId: "a_aaaaaaaa" }), transfer({ destinationAccountId: "a_aaaaaaaa" }), transfer({ sourceAccountId: null }),
    ];
    const result = parseFinanceState(stateOf({ transactions: [tx(), transfer(), ...invalid] }));
    expect(result.state.transactions).toEqual([tx(), transfer()]);
    expect(result.lossy).toBe(true);
  });

  test("keeps a migrated expense without an account and keeps unknown references", () => {
    const rows = [tx({ accountId: null }), tx({ id: "e_bbbbbbbb", accountId: "a_zzzzzzzz", categoryId: "x_gone0000" })];
    expect(parseFinanceState(stateOf({ transactions: rows }))).toEqual({ state: stateOf({ transactions: rows }), valid: true, lossy: false });
  });

  test("drops invalid transaction rows and duplicate ids while keeping the first", () => {
    const bad = [
      tx({ id: "bad" }), tx({ id: "e_bbbbbbb1", amount: 0 }), tx({ id: "e_bbbbbbb2", amount: 1.5 }),
      tx({ id: "e_bbbbbbb3", date: "2026-02-30" }), tx({ id: "e_bbbbbbb4", note: "x".repeat(201) }), tx({ id: "e_bbbbbbb5", merchant: "x".repeat(81) }),
    ];
    const result = parseFinanceState(stateOf({ transactions: [tx(), tx({ amount: 1 }), ...bad] }));
    expect(result.state.transactions).toEqual([tx()]);
    expect(result.lossy).toBe(true);
  });

  test("validates accounts and keeps the first duplicate", () => {
    const bad = [account({ id: "a_bbbbbbb1", name: " " }), account({ id: "a_bbbbbbb2", openingBalance: -1 }), account({ id: "a_bbbbbbb3", openingBalance: 1.5 })];
    const result = parseFinanceState(stateOf({ accounts: [account(), account({ name: "Other" }), ...bad] }));
    expect(result.state.accounts).toEqual([account()]);
    expect(result.lossy).toBe(true);
  });

  test("validates custom and built-in categories and uniqueness per scope", () => {
    const good = [
      { id: "x_aaaaaaaa", scope: "expense", name: "Pets", archived: false, custom: true },
      { id: "food", scope: "expense", name: null, archived: true, custom: false },
      { id: "salary", scope: "income", name: null, archived: false, custom: false },
    ] as FinanceStateV2["categories"];
    const bad = [
      { id: "x_bbbbbbb1", scope: "expense", name: null, archived: false, custom: true },
      { id: "nonsense", scope: "expense", name: null, archived: false, custom: false },
      { id: "salary", scope: "expense", name: null, archived: false, custom: false },
      { id: "x_bbbbbbb2", scope: "expense", name: "pets", archived: false, custom: true },
    ] as FinanceStateV2["categories"];
    const result = parseFinanceState(stateOf({ categories: [...good, ...bad] }));
    expect(result.state.categories).toEqual(good);
    expect(result.lossy).toBe(true);
  });

  test("reads budgets, normalizes duplicate acknowledgements, and drops invalid or duplicate periods", () => {
    const valid = { id: "b_202612_food", categoryId: "food", month: "2026-12", limit: 100000, thresholds: [80, 100] as [80, 100], acknowledged: [100, 80, 80] as Array<80 | 100>, createdAt: STAMP, updatedAt: STAMP };
    const duplicate = { ...valid, id: "b_202612_other", limit: 2 };
    const invalid = { ...valid, id: "bad", month: "2026-13" };
    const result = parseFinanceState(stateOf({ budgets: [valid, duplicate, invalid] }));
    expect(result.state.budgets).toEqual([{ ...valid, acknowledged: [80, 100] }]);
    expect(result.lossy).toBe(true);
  });

  test("a state over a count or byte limit is invalid instead of cut", () => {
    const many = Array.from({ length: MAX_FINANCE_TRANSACTIONS + 1 }, (_, i) => tx({ id: `e_${String(i).padStart(8, "0")}` }));
    expect(parseFinanceState(stateOf({ transactions: many })).valid).toBe(false);
    const accounts = Array.from({ length: MAX_FINANCE_ACCOUNTS + 1 }, (_, i) => account({ id: `a_${String(i).padStart(8, "0")}`, name: `A${i}` }));
    expect(parseFinanceState(stateOf({ accounts })).valid).toBe(false);
    const rows = Array.from({ length: 4000 }, (_, i) => tx({ id: `e_${i.toString(36).padStart(8, "0")}`, note: "ế".repeat(200) }));
    expect(utf8Length(JSON.stringify(stateOf({ transactions: rows })))).toBeGreaterThan(MAX_FINANCE_STORED_BYTES);
    expect(parseFinanceState(stateOf({ transactions: rows })).valid).toBe(false);
  });

  test("strips unknown fields and never mutates input", () => {
    const input = JSON.parse(JSON.stringify(stateOf({ transactions: [{ ...tx(), extra: 1 }] as unknown as FinanceTransaction[] })));
    const before = JSON.stringify(input);
    expect(parseFinanceState(input).state.transactions).toEqual([tx()]);
    expect(JSON.stringify(input)).toBe(before);
  });
});
