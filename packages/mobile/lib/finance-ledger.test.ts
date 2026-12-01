import { describe, expect, test } from "bun:test";
import {
  accountBalance, accountBalances, addAccount, addTransaction, archiveAccount, removeTransaction, transactionEffect, updateAccount, updateTransaction,
} from "./finance-ledger";
import {
  EMPTY_FINANCE_STATE, MAX_FINANCE_ACCOUNTS, MAX_FINANCE_STORED_BYTES, type FinanceAccount, type FinanceStateV2, type FinanceTransaction,
} from "./finance-model";
import { utf8Length } from "./text-size";

const NOW = "2026-12-01T03:00:00.000Z";
const LATER = "2026-12-02T03:00:00.000Z";
const account = (over: Partial<FinanceAccount> = {}): FinanceAccount => ({ id: "a_aaaaaaaa", name: "Cash", type: "cash", openingBalance: 100000, archived: false, createdAt: NOW, updatedAt: NOW, ...over });
const bank = account({ id: "a_bbbbbbbb", name: "Bank", type: "bank", openingBalance: 50000 });
const tx = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({
  id: "e_aaaaaaaa", type: "expense", amount: 30000, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa",
  sourceAccountId: null, destinationAccountId: null, note: "", merchant: "", createdAt: NOW, updatedAt: NOW, ...over,
});
const income = (over: Partial<FinanceTransaction> = {}) => tx({ id: "i_aaaaaaaa", type: "income", categoryId: "salary", amount: 200000, ...over });
const transfer = (over: Partial<FinanceTransaction> = {}) => tx({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb", amount: 40000, ...over });
const base = (over: Partial<FinanceStateV2> = {}): FinanceStateV2 => ({ ...EMPTY_FINANCE_STATE, accounts: [account(), bank], ...over });
const ok = <T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> => { expect(result.ok).toBe(true); return result as Extract<T, { ok: true }>; };
const total = (state: FinanceStateV2) => accountBalances(state).reduce((sum, row) => sum + (row.balance ?? 0), 0);

describe("account mutations", () => {
  test("adds a trimmed account with opening balance and timestamps", () => {
    const result = ok(addAccount(EMPTY_FINANCE_STATE, { name: "  Wallet ", type: "wallet", openingBalance: 25000 }, NOW, "a_cccccccc"));
    expect(result.state.accounts[0]).toEqual({ id: "a_cccccccc", name: "Wallet", type: "wallet", openingBalance: 25000, archived: false, createdAt: NOW, updatedAt: NOW });
  });

  test("rejects blank/duplicate names, invalid types, invalid balances, and malformed ids", () => {
    expect(addAccount(base(), { name: " ", type: "cash", openingBalance: 0 }, NOW)).toMatchObject({ ok: false, reason: "invalid-name" });
    expect(addAccount(base(), { name: "cash", type: "cash", openingBalance: 0 }, NOW)).toMatchObject({ ok: false, reason: "duplicate-name" });
    expect(addAccount(base(), { name: "X", type: "crypto" as never, openingBalance: 0 }, NOW)).toMatchObject({ ok: false, reason: "invalid-account" });
    for (const openingBalance of [-1, 1.5, 1_000_000_000_000]) expect(addAccount(base(), { name: "Y", type: "cash", openingBalance }, NOW)).toMatchObject({ ok: false, reason: "invalid-amount" });
    expect(addAccount(base(), { name: "Z", type: "cash", openingBalance: 0 }, NOW, "bad")).toMatchObject({ ok: false, reason: "invalid-id" });
  });

  test("stops at the account limit", () => {
    const full = base({ accounts: Array.from({ length: MAX_FINANCE_ACCOUNTS }, (_, i) => account({ id: `a_${String(i).padStart(8, "0")}`, name: `A${i}` })) });
    expect(addAccount(full, { name: "One more", type: "cash", openingBalance: 0 }, NOW)).toMatchObject({ ok: false, reason: "limit" });
  });

  test("renames an account but cannot change its opening balance", () => {
    const result = ok(updateAccount(base(), "a_aaaaaaaa", { name: "Wallet", type: "wallet" }, LATER));
    expect(result.state.accounts[0]).toEqual({ ...account(), name: "Wallet", type: "wallet", updatedAt: LATER });
    expect(updateAccount(base(), "a_aaaaaaaa", { name: "bank" }, LATER)).toMatchObject({ ok: false, reason: "duplicate-name" });
    expect(updateAccount(base(), "a_zzzzzzzz", { name: "Q" }, LATER)).toMatchObject({ ok: false, reason: "unknown" });
  });

  test("archives an account while keeping historical transactions", () => {
    const state = base({ transactions: [tx()] });
    const result = ok(archiveAccount(state, "a_aaaaaaaa", LATER));
    expect(result.state.accounts[0]).toMatchObject({ archived: true, updatedAt: LATER });
    expect(result.state.transactions).toEqual(state.transactions);
    expect(accountBalance(result.state, "a_aaaaaaaa")).toBe(70000);
  });
});

describe("derived balances", () => {
  test("opening plus income minus expense, with transfers moving equal amounts between accounts", () => {
    const state = base({ transactions: [tx(), income(), transfer()] });
    expect(accountBalance(state, "a_aaaaaaaa")).toBe(100000 - 30000 + 200000 - 40000);
    expect(accountBalance(state, "a_bbbbbbbb")).toBe(50000 + 40000);
    expect(total(state)).toBe(320000);
  });

  test("transfers leave total balance unchanged", () => {
    const before = base({ transactions: [tx(), income()] });
    const after = base({ transactions: [tx(), income(), transfer()] });
    expect(total(after)).toBe(total(before));
  });

  test("allows negative balance and excludes unassigned legacy rows", () => {
    expect(accountBalance(base({ transactions: [tx({ amount: 150000 })] }), "a_aaaaaaaa")).toBe(-50000);
    expect(accountBalance(base({ transactions: [tx({ accountId: null })] }), "a_aaaaaaaa")).toBe(100000);
  });

  test("returns null for unknown accounts and totals beyond safe integer precision", () => {
    expect(accountBalance(base(), "a_zzzzzzzz")).toBeNull();
    const rows = Array.from({ length: 9100 }, (_, i) => income({ id: `i_${i.toString(36).padStart(8, "0")}`, amount: 999_999_999_999 }));
    const state = base({ transactions: rows });
    expect(accountBalance(state, "a_aaaaaaaa")).toBeNull();
    expect(accountBalances(state)).toContainEqual({ accountId: "a_aaaaaaaa", balance: null });
  });

  test("reports signed effects per account", () => {
    expect(transactionEffect(tx(), "a_aaaaaaaa")).toBe(-30000);
    expect(transactionEffect(income(), "a_aaaaaaaa")).toBe(200000);
    expect(transactionEffect(transfer(), "a_aaaaaaaa")).toBe(-40000);
    expect(transactionEffect(transfer(), "a_bbbbbbbb")).toBe(40000);
    expect(transactionEffect(tx(), "a_bbbbbbbb")).toBe(0);
  });
});

describe("transaction mutations", () => {
  test("adds expense, income and transfer and derives balances", () => {
    let state = base();
    for (const row of [tx(), income(), transfer()]) state = ok(addTransaction(state, row)).state;
    expect(state.transactions.map(row => row.id)).toEqual(["e_aaaaaaaa", "i_aaaaaaaa", "t_aaaaaaaa"]);
    expect(accountBalance(state, "a_bbbbbbbb")).toBe(90000);
  });

  test("duplicate transaction id is a no-op", () => {
    const first = ok(addTransaction(base(), tx()));
    expect(addTransaction(first.state, tx({ amount: 1 }))).toMatchObject({ ok: true, state: first.state, id: "e_aaaaaaaa" });
  });

  test("rejects malformed id, amount, date, note or merchant", () => {
    expect(addTransaction(base(), tx({ id: "bad" }))).toMatchObject({ ok: false, reason: "invalid-id" });
    expect(addTransaction(base(), tx({ id: "i_aaaaaaaa" }))).toMatchObject({ ok: false, reason: "invalid-id" });
    for (const amount of [0, -5, 1.5, 1_000_000_000_000]) expect(addTransaction(base(), tx({ amount }))).toMatchObject({ ok: false, reason: "invalid-amount" });
    expect(addTransaction(base(), tx({ date: "2026-02-30" }))).toMatchObject({ ok: false, reason: "invalid-date" });
    expect(addTransaction(base(), tx({ note: "x".repeat(201) }))).toMatchObject({ ok: false, reason: "invalid-text" });
    expect(addTransaction(base(), tx({ merchant: "x".repeat(81) }))).toMatchObject({ ok: false, reason: "invalid-text" });
  });

  test("requires an active category of matching scope", () => {
    expect(addTransaction(base(), tx({ categoryId: "salary" }))).toMatchObject({ ok: false, reason: "invalid-category" });
    expect(addTransaction(base(), income({ categoryId: "food" }))).toMatchObject({ ok: false, reason: "invalid-category" });
    expect(addTransaction(base(), tx({ categoryId: "x_gone0000" }))).toMatchObject({ ok: false, reason: "invalid-category" });
    const custom = { id: "x_aaaaaaaa", scope: "expense" as const, name: "Pets", archived: false, custom: true };
    expect(addTransaction(base({ categories: [custom] }), tx({ categoryId: "x_aaaaaaaa" })).ok).toBe(true);
    expect(addTransaction(base({ categories: [{ ...custom, archived: true }] }), tx({ categoryId: "x_aaaaaaaa" }))).toMatchObject({ ok: false, reason: "archived" });
  });

  test("requires active accounts and distinct transfer accounts", () => {
    expect(addTransaction(base(), tx({ accountId: "a_zzzzzzzz" }))).toMatchObject({ ok: false, reason: "invalid-account" });
    expect(addTransaction(base(), tx({ accountId: null }))).toMatchObject({ ok: false, reason: "invalid-account" });
    expect(addTransaction(base({ accounts: [account({ archived: true }), bank] }), tx())).toMatchObject({ ok: false, reason: "archived" });
    expect(addTransaction(base(), transfer({ destinationAccountId: "a_aaaaaaaa" }))).toMatchObject({ ok: false, reason: "same-account" });
    expect(addTransaction(base(), transfer({ destinationAccountId: "a_zzzzzzzz" }))).toMatchObject({ ok: false, reason: "invalid-account" });
    expect(addTransaction(base({ accounts: [account(), { ...bank, archived: true }] }), transfer())).toMatchObject({ ok: false, reason: "archived" });
  });

  test("validates per-type structure and allows unassigned expense only for migration compatibility", () => {
    expect(addTransaction(base(), transfer({ categoryId: "food" }))).toMatchObject({ ok: false, reason: "invalid-category" });
    expect(addTransaction(base(), transfer({ accountId: "a_aaaaaaaa" }))).toMatchObject({ ok: false, reason: "invalid-account" });
    expect(addTransaction(base(), tx({ sourceAccountId: "a_aaaaaaaa" }))).toMatchObject({ ok: false, reason: "invalid-account" });
    expect(addTransaction(base(), tx({ accountId: null }), { allowUnassigned: true }).ok).toBe(true);
    expect(addTransaction(base(), transfer({ sourceAccountId: null }), { allowUnassigned: true }).ok).toBe(false);
  });

  test("refuses a transaction that would exceed the stored value byte limit", () => {
    const row = (index: number) => tx({ id: `e_${index.toString(36).padStart(8, "0")}`, note: "ế".repeat(200) });
    const perRow = utf8Length(JSON.stringify(row(0))) + 1;
    const room = MAX_FINANCE_STORED_BYTES - utf8Length(JSON.stringify(base()));
    // One build, sized from a measured row: this many rows leave less than one more row of room.
    const state = base({ transactions: Array.from({ length: Math.floor(room / perRow) }, (_, i) => row(i)) });
    expect(utf8Length(JSON.stringify(state))).toBeLessThanOrEqual(MAX_FINANCE_STORED_BYTES);
    expect(addTransaction(state, tx({ id: "e_zzzzzzzz", note: "ế".repeat(200) }))).toMatchObject({ ok: false, reason: "limit" });
  });

  test("does not mutate state", () => {
    const state = base({ transactions: [tx()] });
    const before = JSON.stringify(state);
    addTransaction(state, income());
    expect(JSON.stringify(state)).toBe(before);
  });

  test("updates income amount and note while preserving its unchanged income category", () => {
    const state = base({ transactions: [income()] });
    const updated = updateTransaction(state, "i_aaaaaaaa", { amount: 250000, note: "Pay" }, LATER);
    expect(updated).toMatchObject({ ok: true });
    if (updated.ok) expect(updated.state.transactions[0]).toEqual(income({ amount: 250000, note: "Pay", updatedAt: LATER }));
  });

  test("updates a transaction and recalculates effects, validates the whole replacement and preserves createdAt", () => {
    const state = base({ transactions: [tx(), transfer()] });
    const updated = ok(updateTransaction(state, "e_aaaaaaaa", { amount: 50000, note: "Phở" }, LATER));
    expect(updated.state.transactions[0]).toEqual(tx({ amount: 50000, note: "Phở", updatedAt: LATER }));
    expect(accountBalance(updated.state, "a_aaaaaaaa")).toBe(10000);
    expect(updateTransaction(state, "e_aaaaaaaa", { amount: 0 }, LATER)).toMatchObject({ ok: false, reason: "invalid-amount" });
    expect(updateTransaction(state, "e_aaaaaaaa", { categoryId: null }, LATER)).toMatchObject({ ok: false, reason: "invalid-category" });
    expect(updateTransaction(state, "t_aaaaaaaa", { destinationAccountId: "a_aaaaaaaa" }, LATER)).toMatchObject({ ok: false, reason: "same-account" });
    expect(updateTransaction(state, "e_zzzzzzzz", { amount: 1 }, LATER)).toMatchObject({ ok: false, reason: "unknown" });
  });

  test("moves an expense and transfer between accounts correctly", () => {
    const state = base({ transactions: [tx(), transfer()] });
    const moved = ok(updateTransaction(state, "e_aaaaaaaa", { accountId: "a_bbbbbbbb" }, LATER));
    expect(accountBalance(moved.state, "a_aaaaaaaa")).toBe(100000 - 40000);
    expect(accountBalance(moved.state, "a_bbbbbbbb")).toBe(50000 - 30000 + 40000);
    const transferred = ok(updateTransaction(state, "t_aaaaaaaa", { amount: 10000, sourceAccountId: "a_bbbbbbbb", destinationAccountId: "a_aaaaaaaa" }, LATER));
    expect(total(transferred.state)).toBe(total(state));
  });

  test("allows an existing row to retain historical archived or unknown references but refuses a new archived reference", () => {
    const legacy = tx({ categoryId: "x_gone0000" });
    const state = base({ accounts: [account({ archived: true }), bank], transactions: [legacy] });
    expect(updateTransaction(state, "e_aaaaaaaa", { note: "updated" }, LATER).ok).toBe(true);
    expect(updateTransaction(state, "e_aaaaaaaa", { accountId: "a_bbbbbbbb" }, LATER).ok).toBe(true);
    const activeToArchived = base({ accounts: [account(), { ...bank, archived: true }], transactions: [tx()] });
    expect(updateTransaction(activeToArchived, "e_aaaaaaaa", { accountId: "a_bbbbbbbb" }, LATER)).toMatchObject({ ok: false, reason: "archived" });
    expect(updateTransaction(base({ transactions: [tx()] }), "e_aaaaaaaa", { accountId: "a_zzzzzzzz" }, LATER)).toMatchObject({ ok: false, reason: "invalid-account" });
  });

  test("removes a transaction and its account effect", () => {
    const result = ok(removeTransaction(base({ transactions: [tx(), transfer()] }), "t_aaaaaaaa"));
    expect(result.state.transactions).toEqual([tx()]);
    expect(accountBalance(result.state, "a_bbbbbbbb")).toBe(50000);
    expect(removeTransaction(base(), "e_zzzzzzzz")).toMatchObject({ ok: false, reason: "unknown" });
  });
});
