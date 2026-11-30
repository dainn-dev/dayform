import { describe, expect, test } from "bun:test";
import { addExpense, DEFAULT_EXPENSES_STATE, type Expense } from "./expenses";
import { answerExpenseQuery, classifyExpenseIntent, expenseInputNeedsStore, expenseQuestion } from "./expense-intent";
import type { Currency } from "./money";

const now = new Date(2026, 10, 30, 14);
const ctx = (currency: Currency = "VND") => ({ currency, now, state: DEFAULT_EXPENSES_STATE });
const expense = (id: string, amount: number, date: string, category: string): Expense => ({ id, amount, date, category, note: "", createdAt: `${date}T12:00:00.000Z` });

describe("classifyExpenseIntent", () => {
  test("treats a spending question with an amount and category word as a question", () => {
    expect(classifyExpenseIntent("tháng này tôi đã chi bao nhiêu cho ăn uống? 45k", ctx()).kind).toBe("question");
  });
  test("does not classify spend wording without an amount as an expense", () => {
    expect(classifyExpenseIntent("mua sữa", ctx()).kind).toBe("not-expense");
  });
  test("does not steal a task sentence just because it contains a number", () => {
    expect(classifyExpenseIntent("họp team 45 phút", ctx()).kind).toBe("not-expense");
    expect(classifyExpenseIntent("ôn bài 2 giờ", ctx()).kind).toBe("not-expense");
  });
  test("a bare number in a task sentence is not an unclear expense amount", () => {
    for (const text of ["họp thứ 2", "chạy 5km", "đọc 30 trang", "thêm mua 3 quả trứng", "họp ngày 15"]) {
      expect(classifyExpenseIntent(text, ctx()).kind).toBe("not-expense");
    }
  });
  test("a bare number with a spend context still asks for the amount", () => {
    expect(classifyExpenseIntent("ăn trưa 45", ctx()).kind).toBe("needs-amount");
    expect(classifyExpenseIntent("chi 45", ctx()).kind).toBe("needs-amount");
  });
  test("recognises expense input even when the store is unavailable, so it is never sent to the AI", () => {
    expect(expenseInputNeedsStore("ăn trưa 45k", ctx())).toBe(true);
    expect(expenseInputNeedsStore("tháng này chi bao nhiêu?", ctx())).toBe(true);
    expect(expenseInputNeedsStore("họp team 45 phút", ctx())).toBe(false);
  });
  test("recognizes a parsed expense record", () => {
    expect(classifyExpenseIntent("ăn trưa 45k hôm qua", ctx())).toMatchObject({ kind: "record", draft: { amount: 45000, date: "2026-11-29", category: "food" } });
  });
  test("preserves ambiguous amount clarification", () => {
    expect(classifyExpenseIntent("ăn trưa 45", ctx()).kind).toBe("needs-amount");
  });
  test("preserves wrong-currency clarification", () => {
    expect(classifyExpenseIntent("lunch $12", ctx())).toMatchObject({ kind: "wrong-currency", found: "USD" });
  });
  test("preserves invalid-amount clarification", () => {
    expect(classifyExpenseIntent("ăn 9999999999999k", ctx()).kind).toBe("invalid-amount");
  });
});

describe("answerExpenseQuery", () => {
  const state = [expense("e_aaaa0001", 45000, "2026-11-30", "food"), expense("e_aaaa0002", 120000, "2026-11-12", "transport"), expense("e_aaaa0003", 30000, "2026-10-31", "food")].reduce((current, item) => {
    const result = addExpense(current, item);
    if (!result.ok) throw new Error(result.reason);
    return result.state;
  }, DEFAULT_EXPENSES_STATE);

  test("returns today's total", () => expect(answerExpenseQuery("hôm nay tôi đã chi bao nhiêu?", state, now)).toMatchObject({ kind: "today-total", amount: 45000 }));
  test("returns the current month total", () => expect(answerExpenseQuery("tháng này đã chi bao nhiêu?", state, now)).toMatchObject({ kind: "month-total", amount: 165000 }));
  test("returns the current month category total", () => expect(answerExpenseQuery("tháng này ăn uống hết bao nhiêu?", state, now)).toMatchObject({ kind: "category-month-total", amount: 45000, category: "food" }));
  test("returns zero for an empty month", () => expect(answerExpenseQuery("tháng này đã chi bao nhiêu?", DEFAULT_EXPENSES_STATE, now)).toMatchObject({ kind: "month-total", amount: 0 }));
  test("a question that is not about money is not a spending question", () => {
    for (const text of ["hôm nay còn bao nhiêu việc, bao giờ hết?", "how much time did I spend on focus today?", "chị ơi hôm nay có bao nhiêu việc"]) {
      expect(expenseQuestion(text)).toBe(false);
      expect(answerExpenseQuery(text, state, now)).toBeNull();
    }
  });
  test("a category named with today answers for that category only", () => {
    expect(answerExpenseQuery("hôm nay ăn uống hết bao nhiêu tiền?", state, now)).toMatchObject({ kind: "category-today-total", amount: 45000, category: "food" });
  });
  test("returns null for unsupported questions", () => expect(answerExpenseQuery("tôi thích tiền mặt không?", state, now)).toBeNull());
  test("a spending question the device cannot answer is still recognised as one, so it never reaches the AI", () => {
    expect(answerExpenseQuery("năm nay tôi chi bao nhiêu?", state, now)).toBeNull();
    expect(expenseQuestion("năm nay tôi chi bao nhiêu?")).toBe(true);
    expect(expenseQuestion("lịch hôm nay có gì?")).toBe(false);
  });
});
