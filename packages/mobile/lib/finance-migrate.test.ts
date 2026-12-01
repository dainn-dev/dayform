import { describe, expect, test } from "bun:test";
import { EMPTY_FINANCE_STATE, MAX_FINANCE_STORED_BYTES, parseFinanceState } from "./finance-model";
import { migrateExpensesToFinance, parseFinanceText } from "./finance-migrate";
import { DEFAULT_EXPENSES_STATE, type Expense, type ExpensesState } from "./expenses";
import { utf8Length } from "./text-size";

const expense = (over: Partial<Expense> = {}): Expense => ({
  id: "e_aaaaaaaa", amount: 45000, date: "2026-11-30", category: "food", note: "Ăn trưa", createdAt: "2026-11-30T05:00:00.000Z", ...over,
});
const legacy = (items: Expense[], categories: ExpensesState["categories"] = []): ExpensesState => ({ items, categories });

describe("migrateExpensesToFinance", () => {
  test("preserves every legacy expense field and maps custom categories", () => {
    const row = expense({ category: "x_aaaaaaaa", note: "Cho mèo" });
    const result = migrateExpensesToFinance(legacy([row], [{ id: "x_aaaaaaaa", name: "Thú cưng" }]));
    expect(result.transactions).toEqual([{
      id: row.id, type: "expense", amount: row.amount, date: row.date, categoryId: row.category, accountId: null,
      sourceAccountId: null, destinationAccountId: null, note: row.note, merchant: "", createdAt: row.createdAt, updatedAt: row.createdAt,
    }]);
    expect(result.categories).toContainEqual({ id: "x_aaaaaaaa", scope: "expense", name: "Thú cưng", archived: false, custom: true });
  });

  test("invents no account, opening balance or budget", () => {
    const result = migrateExpensesToFinance(legacy([expense(), expense({ id: "e_bbbbbbbb" })]));
    expect(result.accounts).toEqual([]);
    expect(result.budgets).toEqual([]);
    expect(result.version).toBe(2);
  });

  test("preserves order and unknown category ids without recategorising", () => {
    const rows = [expense({ id: "e_bbbbbbbb", category: "gone" }), expense({ id: "e_aaaaaaaa" })];
    const result = migrateExpensesToFinance(legacy(rows));
    expect(result.transactions.map(row => [row.id, row.categoryId])).toEqual([["e_bbbbbbbb", "gone"], ["e_aaaaaaaa", "food"]]);
  });

  test("does not mutate input and produces a valid v2 state", () => {
    const input = legacy([expense()], [{ id: "x_aaaaaaaa", name: "Pets" }]);
    const before = JSON.stringify(input);
    const result = migrateExpensesToFinance(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(parseFinanceState(JSON.parse(JSON.stringify(result)))).toEqual({ state: result, valid: true, lossy: false });
  });
});

describe("parseFinanceText", () => {
  test("reads a v1 ledger as v2 and marks it migrated", () => {
    const stored = legacy([expense()], [{ id: "x_aaaaaaaa", name: "Pets" }]);
    const result = parseFinanceText(JSON.stringify(stored));
    expect(result).toMatchObject({ valid: true, lossy: false, migrated: true });
    expect(result.state).toEqual(migrateExpensesToFinance(stored));
  });

  test("migrates an empty v1 ledger into the empty v2 state", () => {
    expect(parseFinanceText(JSON.stringify(DEFAULT_EXPENSES_STATE))).toEqual({ state: EMPTY_FINANCE_STATE, valid: true, lossy: false, migrated: true });
  });

  test("reading v2 again changes nothing and does not migrate twice", () => {
    const first = parseFinanceText(JSON.stringify(legacy([expense(), expense({ id: "e_bbbbbbbb", category: "gone" })])));
    const second = parseFinanceText(JSON.stringify(first.state));
    expect(second).toEqual({ state: first.state, valid: true, lossy: false, migrated: false });
  });

  test("a lossy v1 ledger remains lossy so storage is set aside, not rewritten", () => {
    const text = JSON.stringify({ items: [expense(), { ...expense({ id: "e_bbbbbbbb" }), amount: "lots" }], categories: [] });
    expect(parseFinanceText(text)).toMatchObject({ valid: true, lossy: true, migrated: true });
  });

  test("broken JSON, a broken v1 envelope and a newer version are invalid", () => {
    for (const text of ["nope", JSON.stringify({ items: "x" }), JSON.stringify({ ...EMPTY_FINANCE_STATE, version: 3 }), "null", "[]"]) {
      expect(parseFinanceText(text)).toEqual({ state: EMPTY_FINANCE_STATE, valid: false, lossy: true, migrated: false });
    }
  });

  test("keeps an oversized migrated v1 ledger readable without claiming it is lossless", () => {
    const rows = Array.from({ length: 3300 }, (_, i) => expense({ id: `e_${i.toString(36).padStart(8, "0")}`, note: "a".repeat(200) }));
    const source = legacy(rows);
    const text = JSON.stringify(source);
    expect(utf8Length(text)).toBeLessThanOrEqual(MAX_FINANCE_STORED_BYTES);
    expect(utf8Length(JSON.stringify(migrateExpensesToFinance(source)))).toBeGreaterThan(MAX_FINANCE_STORED_BYTES);
    expect(parseFinanceText(text)).toEqual({ state: migrateExpensesToFinance(source), valid: true, lossy: true, migrated: true });
  });
});
