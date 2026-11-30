import { describe, expect, test } from "bun:test";
import { addExpense, DEFAULT_EXPENSES_STATE, type Expense } from "./expenses";
import { expenseFormToExpense, monthView, shiftMonth, validateExpenseForm, type ExpenseForm } from "./expenses-view";

const item = (id: string, amount: number, date: string, category = "food"): Expense => ({ id, amount, date, category, note: "", createdAt: `${date}T08:00:00.000Z` });
const stateOf = (...items: Expense[]) => items.reduce((state, next) => {
  const result = addExpense(state, next);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}, DEFAULT_EXPENSES_STATE);

describe("shiftMonth", () => {
  test("moves a month back and forward across a year, keeping a valid day", () => {
    expect(shiftMonth("2026-01-15", -1)).toBe("2025-12-01");
    expect(shiftMonth("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftMonth("2026-03-31", -1)).toBe("2026-02-01");
  });
});

describe("monthView", () => {
  const state = stateOf(item("e_aaaaaaaa", 100, "2026-10-31"), item("e_bbbbbbbb", 200, "2026-11-01", "transport"), item("e_cccccccc", 300, "2026-11-30"));

  test("holds the total, the categories and the day groups of the chosen month only", () => {
    const view = monthView(state, "2026-11-15");
    expect(view.total).toBe(500);
    expect(view.categories).toEqual([{ category: "food", total: 300 }, { category: "transport", total: 200 }]);
    expect(view.days.map(day => day.date)).toEqual(["2026-11-30", "2026-11-01"]);
    expect(view.empty).toBe(false);
  });

  test("an empty month says so and totals zero", () => {
    expect(monthView(state, "2026-09-01")).toMatchObject({ total: 0, empty: true, categories: [], days: [] });
  });

  test("each category bar knows its share of the largest one", () => {
    const view = monthView(state, "2026-11-15");
    expect(view.categories.map(row => view.share(row.total))).toEqual([1, 200 / 300]);
  });
});

describe("expense form", () => {
  const form = (patch: Partial<ExpenseForm> = {}): ExpenseForm => ({ amount: "45000", date: "2026-11-30", category: "food", note: " Ăn trưa ", ...patch });

  test("a valid form becomes an expense with an exact integer amount and a trimmed note", () => {
    expect(validateExpenseForm(form(), "VND")).toBeNull();
    expect(expenseFormToExpense(form(), "VND", { id: "e_aaaaaaaa", createdAt: "2026-11-30T05:00:00.000Z" })).toEqual({
      id: "e_aaaaaaaa", amount: 45000, date: "2026-11-30", category: "food", note: "Ăn trưa", createdAt: "2026-11-30T05:00:00.000Z",
    });
  });

  test("dollars are typed with cents and stored in cents", () => {
    expect(expenseFormToExpense(form({ amount: "12.50" }), "USD", { id: "e_aaaaaaaa", createdAt: "x" })?.amount).toBe(1250);
  });

  test("names the first problem: amount, date, note", () => {
    expect(validateExpenseForm(form({ amount: "" }), "VND")).toBe("amount");
    expect(validateExpenseForm(form({ amount: "0" }), "VND")).toBe("amount");
    expect(validateExpenseForm(form({ amount: "12.5" }), "VND")).toBe("amount");
    expect(validateExpenseForm(form({ date: "2026-02-30" }), "VND")).toBe("date");
    expect(validateExpenseForm(form({ note: "x".repeat(201) }), "VND")).toBe("note");
  });

  test("an invalid form never becomes an expense", () => {
    expect(expenseFormToExpense(form({ amount: "abc" }), "VND", { id: "e_aaaaaaaa", createdAt: "x" })).toBeNull();
  });
});
