import { describe, expect, test } from "bun:test";
import { hasFinanceData, importFinanceState, mergeFinanceState } from "./finance-merge";
import {
  EMPTY_FINANCE_STATE, MAX_FINANCE_ACCOUNTS, MAX_FINANCE_STORED_BYTES, MAX_FINANCE_TRANSACTIONS,
  type FinanceAccount, type FinanceCategory, type FinanceStateV2, type FinanceTransaction,
} from "./finance-model";
import { utf8Length } from "./text-size";

const STAMP = "2026-12-01T03:00:00.000Z";
const account = (over: Partial<FinanceAccount> = {}): FinanceAccount => ({ id: "a_aaaaaaaa", name: "Cash", type: "cash", openingBalance: 1000, archived: false, createdAt: STAMP, updatedAt: STAMP, ...over });
const tx = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({
  id: "e_aaaaaaaa", type: "expense", amount: 500, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa",
  sourceAccountId: null, destinationAccountId: null, note: "", merchant: "", createdAt: STAMP, updatedAt: STAMP, ...over,
});
const transfer = (over: Partial<FinanceTransaction> = {}) => tx({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", ...over });
const custom = (over: Partial<FinanceCategory> = {}): FinanceCategory => ({ id: "x_aaaaaaaa", scope: "expense", name: "Pets", archived: false, custom: true, ...over });
const stateOf = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, ...over });

describe("hasFinanceData", () => {
  test("is false only for a state with no transaction, account or category", () => {
    expect(hasFinanceData(EMPTY_FINANCE_STATE)).toBe(false);
    expect(hasFinanceData(stateOf({ accounts: [account()] }))).toBe(true);
    expect(hasFinanceData(stateOf({ transactions: [tx()] }))).toBe(true);
    expect(hasFinanceData(stateOf({ categories: [custom()] }))).toBe(true);
  });
});

describe("mergeFinanceState", () => {
  test("replace returns the incoming state", () => {
    const incoming = stateOf({ accounts: [account()] });
    expect(mergeFinanceState(stateOf({ transactions: [tx()] }), incoming, "replace")).toBe(incoming);
  });

  test("merge keeps the current row on an id collision and appends new rows and accounts", () => {
    const current = stateOf({ accounts: [account()], transactions: [tx()] });
    const incoming = stateOf({ accounts: [account({ name: "Changed" }), account({ id: "a_bbbbbbbb", name: "Bank", type: "bank" })], transactions: [tx({ amount: 999 }), tx({ id: "e_bbbbbbbb", accountId: "a_bbbbbbbb" })] });
    const merged = mergeFinanceState(current, incoming, "merge");
    expect(merged.accounts.map(row => [row.id, row.name])).toEqual([["a_aaaaaaaa", "Cash"], ["a_bbbbbbbb", "Bank"]]);
    expect(merged.transactions.map(row => [row.id, row.amount, row.accountId])).toEqual([["e_aaaaaaaa", 500, "a_aaaaaaaa"], ["e_bbbbbbbb", 500, "a_bbbbbbbb"]]);
  });

  test("an incoming account with the name of a current one maps its rows to the current account", () => {
    const current = stateOf({ accounts: [account()] });
    const incoming = stateOf({ accounts: [account({ id: "a_cccccccc", name: "cash" })], transactions: [tx({ id: "e_cccccccc", accountId: "a_cccccccc" })] });
    const merged = mergeFinanceState(current, incoming, "merge");
    expect(merged.accounts).toEqual(current.accounts);
    expect(merged.transactions[0].accountId).toBe("a_aaaaaaaa");
  });

  test("a transfer whose two accounts end up as the same account is skipped", () => {
    const current = stateOf({ accounts: [account()] });
    const incoming = stateOf({
      accounts: [account({ id: "a_cccccccc", name: "CASH" }), account({ id: "a_dddddddd", name: "cash " })],
      transactions: [transfer({ id: "t_cccccccc", sourceAccountId: "a_cccccccc", destinationAccountId: "a_dddddddd" })],
    });
    expect(mergeFinanceState(current, incoming, "merge")).toBe(current);
  });

  test("a new account over the account limit is skipped together with the rows that use it", () => {
    const full = stateOf({ accounts: Array.from({ length: MAX_FINANCE_ACCOUNTS }, (_, i) => account({ id: `a_${String(i).padStart(8, "0")}`, name: `A${i}` })) });
    const incoming = stateOf({ accounts: [account({ id: "a_zzzzzzzz", name: "One more" })], transactions: [tx({ id: "e_zzzzzzzz", accountId: "a_zzzzzzzz" })] });
    expect(mergeFinanceState(full, incoming, "merge")).toBe(full);
  });

  test("a category with the same scope and name maps its rows, the same name in another scope is a different category", () => {
    const current = stateOf({ categories: [custom()] });
    const incoming = stateOf({
      categories: [custom({ id: "x_bbbbbbbb", name: "pets" }), custom({ id: "x_cccccccc", scope: "income", name: "Pets" })],
      transactions: [tx({ id: "e_bbbbbbbb", categoryId: "x_bbbbbbbb", accountId: null }), tx({ id: "i_bbbbbbbb", type: "income", categoryId: "x_cccccccc", accountId: null })],
    });
    const merged = mergeFinanceState(current, incoming, "merge");
    expect(merged.categories.map(row => row.id)).toEqual(["x_aaaaaaaa", "x_cccccccc"]);
    expect(merged.transactions.map(row => row.categoryId)).toEqual(["x_aaaaaaaa", "x_cccccccc"]);
  });

  test("an incoming built-in category is added only when the current state has none of that id", () => {
    const builtin = (archived: boolean): FinanceCategory => ({ id: "food", scope: "expense", name: null, archived, custom: false });
    expect(mergeFinanceState(stateOf({ categories: [builtin(false)] }), stateOf({ categories: [builtin(true)] }), "merge").categories).toEqual([builtin(false)]);
    expect(mergeFinanceState(EMPTY_FINANCE_STATE, stateOf({ categories: [builtin(true)] }), "merge").categories).toEqual([builtin(true)]);
  });

  test("rows keep a category id that no category defines, nothing is recategorised", () => {
    const merged = mergeFinanceState(EMPTY_FINANCE_STATE, stateOf({ transactions: [tx({ accountId: null, categoryId: "x_gone0000" })] }), "merge");
    expect(merged.transactions[0].categoryId).toBe("x_gone0000");
  });

  test("stops at the transaction limit", () => {
    const current = stateOf({ transactions: Array.from({ length: MAX_FINANCE_TRANSACTIONS }, (_, i) => tx({ id: `e_${String(i).padStart(8, "0")}`, accountId: null })) });
    expect(mergeFinanceState(current, stateOf({ transactions: [tx({ id: "e_zzzzzzzz", accountId: null })] }), "merge")).toBe(current);
  });

  test("remaps a budget to the existing same-name category during merge", () => {
    const currentCategory = custom();
    const incomingCategory = custom({ id: "x_bbbbbbbb", name: "pets" });
    const incomingBudget = { id: "b_202612_x_bbbbbbbb", categoryId: incomingCategory.id, month: "2026-12", limit: 100, thresholds: [80, 100] as [80, 100], acknowledged: [] as Array<80 | 100>, createdAt: STAMP, updatedAt: STAMP };
    const merged = mergeFinanceState(stateOf({ categories: [currentCategory] }), stateOf({ categories: [incomingCategory], budgets: [incomingBudget] }), "merge");
    expect(merged.budgets).toEqual([{ ...incomingBudget, categoryId: currentCategory.id }]);
  });

  test("merges budgets by category/month, keeping the current budget on a collision", () => {
    const currentBudget = { id: "b_202612_food", categoryId: "food", month: "2026-12", limit: 100, thresholds: [80, 100] as [80, 100], acknowledged: [] as Array<80 | 100>, createdAt: STAMP, updatedAt: STAMP };
    const nextBudget = { ...currentBudget, id: "b_202612_transport", categoryId: "transport", limit: 200 };
    const collision = { ...currentBudget, id: "b_other", limit: 999 };
    const merged = mergeFinanceState(stateOf({ budgets: [currentBudget] }), stateOf({ budgets: [collision, nextBudget] }), "merge");
    expect(merged.budgets).toEqual([currentBudget, nextBudget]);
  });

  test("returns the same state when nothing is added and never mutates its inputs", () => {
    const current = stateOf({ accounts: [account()], transactions: [tx()] });
    const incoming = stateOf({ accounts: [account()], transactions: [tx()] });
    const before = JSON.stringify([current, incoming]);
    expect(mergeFinanceState(current, incoming, "merge")).toBe(current);
    mergeFinanceState(current, stateOf({ transactions: [tx({ id: "e_bbbbbbbb" })] }), "merge");
    expect(JSON.stringify([current, incoming])).toBe(before);
  });
});

describe("importFinanceState", () => {
  test("applies a merge that fits", () => {
    expect(importFinanceState(stateOf({ transactions: [tx()] }), stateOf({ transactions: [tx({ id: "e_bbbbbbbb" })] }), "merge")).toMatchObject({ ok: true });
  });

  test("refuses a result that would not fit in one stored value, instead of storing a ledger that cannot be read back", () => {
    const rows = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => tx({ id: `e_${prefix}${i.toString(36).padStart(7, "0")}`, accountId: null, note: "ế".repeat(200) }));
    const current = stateOf({ transactions: rows("a", 1300) });
    const incoming = stateOf({ transactions: rows("b", 1300) });
    expect(utf8Length(JSON.stringify(current))).toBeLessThan(MAX_FINANCE_STORED_BYTES);
    expect(utf8Length(JSON.stringify(incoming))).toBeLessThan(MAX_FINANCE_STORED_BYTES);
    expect(importFinanceState(current, incoming, "merge")).toEqual({ ok: false, reason: "limit" });
  });
});
