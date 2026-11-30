import { describe, expect, test } from "bun:test";
import {
  BUILTIN_EXPENSE_CATEGORIES, DEFAULT_EXPENSES_STATE, MAX_CUSTOM_CATEGORIES, MAX_EXPENSES, addExpense, addExpenseCategory,
  groupByDay, monthRange, monthTotal, parseExpensesText, removeExpense, removeExpenseCategory, renameExpenseCategory,
  resolveExpenseCategory, totalsByCategory, updateExpense, type Expense, type ExpensesState,
} from "./expenses";

const expense = (over: Partial<Expense> = {}): Expense => ({ id: "e_aaaaaaaa", amount: 45000, date: "2026-11-30", category: "food", note: "Ăn trưa", createdAt: "2026-11-30T05:00:00.000Z", ...over });
const stateOf = (items: Expense[], categories: ExpensesState["categories"] = []): ExpensesState => ({ items, categories });

describe("addExpense / updateExpense / removeExpense", () => {
  test("adds an expense and adding the same id again changes nothing", () => {
    const first = addExpense(DEFAULT_EXPENSES_STATE, expense());
    expect(first).toEqual({ ok: true, state: stateOf([expense()]), id: "e_aaaaaaaa" });
    if (!first.ok) throw new Error("not added");
    expect(addExpense(first.state, expense({ amount: 1 }))).toMatchObject({ ok: true, state: first.state });
  });
  test("refuses bad amounts, dates, notes, categories and ids", () => {
    expect(addExpense(DEFAULT_EXPENSES_STATE, expense({ amount: 0 }))).toEqual({ ok: false, reason: "invalid-amount" });
    expect(addExpense(DEFAULT_EXPENSES_STATE, expense({ amount: 10.5 }))).toEqual({ ok: false, reason: "invalid-amount" });
    expect(addExpense(DEFAULT_EXPENSES_STATE, expense({ amount: 1_000_000_000_000 }))).toEqual({ ok: false, reason: "invalid-amount" });
    expect(addExpense(DEFAULT_EXPENSES_STATE, expense({ date: "2026-02-30" }))).toEqual({ ok: false, reason: "invalid-date" });
    expect(addExpense(DEFAULT_EXPENSES_STATE, expense({ note: "x".repeat(201) }))).toEqual({ ok: false, reason: "invalid-note" });
    expect(addExpense(DEFAULT_EXPENSES_STATE, expense({ id: "bad" }))).toEqual({ ok: false, reason: "invalid-id" });
    expect(addExpense(DEFAULT_EXPENSES_STATE, expense({ category: "" }))).toEqual({ ok: false, reason: "invalid-category" });
  });
  test("stops at the expense limit", () => {
    const items = Array.from({ length: MAX_EXPENSES }, (_, i) => expense({ id: `e_${String(i).padStart(8, "0")}` }));
    expect(addExpense(stateOf(items), expense({ id: "e_zzzzzzzz" }))).toEqual({ ok: false, reason: "limit" });
  });
  test("updates one expense while leaving the rest unchanged", () => {
    const state = stateOf([expense(), expense({ id: "e_bbbbbbbb", amount: 10000 })]);
    expect(updateExpense(state, "e_aaaaaaaa", { amount: 50000, note: "Phở" })).toMatchObject({
      ok: true, state: stateOf([expense({ amount: 50000, note: "Phở" }), expense({ id: "e_bbbbbbbb", amount: 10000 })]),
    });
    expect(updateExpense(state, "e_zzzzzzzz", { amount: 5 })).toEqual({ ok: false, reason: "unknown" });
    expect(updateExpense(state, "e_aaaaaaaa", { amount: -1 })).toEqual({ ok: false, reason: "invalid-amount" });
  });
  test("removes an expense", () => {
    expect(removeExpense(stateOf([expense()]), "e_aaaaaaaa")).toEqual({ ok: true, state: stateOf([]) });
    expect(removeExpense(DEFAULT_EXPENSES_STATE, "e_zzzzzzzz")).toEqual({ ok: false, reason: "unknown" });
  });
});

describe("expense categories", () => {
  test("built-in ids are stable and unknown ids resolve to Other", () => {
    expect(BUILTIN_EXPENSE_CATEGORIES).toEqual(["food", "transport", "home", "shopping", "health", "fun", "other"]);
    expect(resolveExpenseCategory(DEFAULT_EXPENSES_STATE, "food")).toEqual({ id: "food", builtin: true, name: null });
    expect(resolveExpenseCategory(DEFAULT_EXPENSES_STATE, "gone")).toEqual({ id: "other", builtin: true, name: null });
  });
  test("adds a trimmed custom category and refuses blanks, duplicates and over-limit", () => {
    const added = addExpenseCategory(DEFAULT_EXPENSES_STATE, "  Thú cưng ", "x_aaaaaaaa");
    expect(added).toEqual({ ok: true, state: stateOf([], [{ id: "x_aaaaaaaa", name: "Thú cưng" }]), id: "x_aaaaaaaa" });
    expect(addExpenseCategory(DEFAULT_EXPENSES_STATE, "   ")).toEqual({ ok: false, reason: "invalid-name" });
    if (!added.ok) throw new Error("not added");
    expect(addExpenseCategory(added.state, "thú cưng", "x_bbbbbbbb")).toEqual({ ok: false, reason: "duplicate-name" });
    const full = stateOf([], Array.from({ length: MAX_CUSTOM_CATEGORIES }, (_, i) => ({ id: `x_${String(i).padStart(8, "0")}`, name: `Nhóm ${i}` })));
    expect(addExpenseCategory(full, "Một nhóm nữa", "x_zzzzzzzz")).toEqual({ ok: false, reason: "limit" });
  });
  test("renames a custom category but refuses a built-in id", () => {
    const state = stateOf([], [{ id: "x_aaaaaaaa", name: "Cũ" }]);
    expect(renameExpenseCategory(state, "x_aaaaaaaa", "Mới")).toEqual({ ok: true, state: stateOf([], [{ id: "x_aaaaaaaa", name: "Mới" }]), id: "x_aaaaaaaa" });
    expect(renameExpenseCategory(state, "food", "Đồ ăn")).toEqual({ ok: false, reason: "unknown" });
  });
  test("removal moves its expenses to Other in the same state change", () => {
    const state = stateOf([expense({ category: "x_aaaaaaaa" }), expense({ id: "e_bbbbbbbb" })], [{ id: "x_aaaaaaaa", name: "Thú cưng" }]);
    expect(removeExpenseCategory(state, "x_aaaaaaaa")).toEqual({ ok: true, state: stateOf([expense({ category: "other" }), expense({ id: "e_bbbbbbbb" })]) });
    expect(removeExpenseCategory(state, "food")).toEqual({ ok: false, reason: "unknown" });
  });
});

describe("month totals and grouping", () => {
  test("gets month boundaries across year change and leap years", () => {
    expect(monthRange("2026-11-30")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(monthRange("2026-12-15")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthRange("2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthRange("2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  test("counts only the requested month using integer units", () => {
    const items = [expense({ id: "e_aaaaaaaa", date: "2026-10-31", amount: 100 }), expense({ id: "e_bbbbbbbb", date: "2026-11-01", amount: 200 }), expense({ id: "e_cccccccc", date: "2026-11-30", amount: 300 }), expense({ id: "e_dddddddd", date: "2026-12-01", amount: 400 })];
    expect(monthTotal(items, "2026-11-15")).toBe(500);
    expect(monthTotal([], "2026-11-15")).toBe(0);
  });
  test("sorts category totals by size and maps unknown categories to Other", () => {
    const items = [expense({ id: "e_aaaaaaaa", amount: 100, category: "food" }), expense({ id: "e_bbbbbbbb", amount: 900, category: "transport" }), expense({ id: "e_cccccccc", amount: 50, category: "gone" }), expense({ id: "e_dddddddd", amount: 200, category: "food" })];
    expect(totalsByCategory(DEFAULT_EXPENSES_STATE, items, "2026-11-15")).toEqual([{ category: "transport", total: 900 }, { category: "food", total: 300 }, { category: "other", total: 50 }]);
  });
  test("groups newest day first and later entries first inside a day", () => {
    const items = [expense({ id: "e_aaaaaaaa", date: "2026-11-29", createdAt: "2026-11-29T01:00:00Z" }), expense({ id: "e_bbbbbbbb", date: "2026-11-30", createdAt: "2026-11-30T01:00:00Z" }), expense({ id: "e_cccccccc", date: "2026-11-30", createdAt: "2026-11-30T09:00:00Z" })];
    expect(groupByDay(items).map(group => [group.date, group.items.map(item => item.id), group.total])).toEqual([["2026-11-30", ["e_cccccccc", "e_bbbbbbbb"], 90000], ["2026-11-29", ["e_aaaaaaaa"], 45000]]);
  });
});

describe("parseExpensesText", () => {
  test("reads a valid state", () => {
    const state = stateOf([expense()], [{ id: "x_aaaaaaaa", name: "Thú cưng" }]);
    expect(parseExpensesText(JSON.stringify(state))).toEqual({ state, valid: true, lossy: false });
  });
  test("drops an invalid record and marks the load lossy", () => {
    const text = JSON.stringify({ items: [expense(), { ...expense({ id: "e_bbbbbbbb" }), amount: "lots" }], categories: [] });
    expect(parseExpensesText(text)).toEqual({ state: stateOf([expense()]), valid: true, lossy: true });
  });
  test("refuses an over-limit state instead of silently truncating", () => {
    const items = Array.from({ length: MAX_EXPENSES + 1 }, (_, i) => expense({ id: `e_${String(i).padStart(8, "0")}` }));
    expect(parseExpensesText(JSON.stringify({ items, categories: [] })).valid).toBe(false);
  });
  test("invalid JSON or envelope returns an invalid empty state", () => {
    expect(parseExpensesText("nope")).toEqual({ state: DEFAULT_EXPENSES_STATE, valid: false, lossy: true });
    expect(parseExpensesText(JSON.stringify({ items: "x" }))).toEqual({ state: DEFAULT_EXPENSES_STATE, valid: false, lossy: true });
  });
  test("duplicate ids keep the first and mark the load lossy", () => {
    const text = JSON.stringify({ items: [expense(), expense({ amount: 1 })], categories: [] });
    expect(parseExpensesText(text)).toEqual({ state: stateOf([expense()]), valid: true, lossy: true });
  });
});
