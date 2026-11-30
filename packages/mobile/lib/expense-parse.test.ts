import { describe, expect, test } from "bun:test";
import { parseExpense } from "./expense-parse";
import { DEFAULT_EXPENSES_STATE } from "./expenses";
import type { Currency } from "./money";

const ctx = (currency: Currency = "VND", now = new Date(2026, 10, 30, 14, 0)) => ({ currency, now, state: DEFAULT_EXPENSES_STATE });

const validRows: [string, number, string, string, string][] = [
  ["ăn trưa 45k", 45000, "food", "2026-11-30", "ăn trưa"],
  ["ăn trưa 45 nghìn hôm qua", 45000, "food", "2026-11-29", "ăn trưa"],
  ["cà phê 1,5 triệu", 1500000, "food", "2026-11-30", "cà phê"],
  ["mua laptop 1.5tr", 1500000, "shopping", "2026-11-30", "mua laptop"],
  ["đóng tiền nhà 1tr5", 1500000, "home", "2026-11-30", "đóng tiền nhà"],
  ["taxi 120.000đ", 120000, "transport", "2026-11-30", "taxi"],
  ["đi chợ 32,000 VND", 32000, "food", "2026-11-30", "đi chợ"],
  ["ăn sáng 2 tỷ", 2000000000, "food", "2026-11-30", "ăn sáng"],
  ["an trua 45k", 45000, "food", "2026-11-30", "an trua"],
  ["mua thuốc 100k ngày mai", 100000, "health", "2026-12-01", "mua thuốc"],
  ["mua áo 100k #shopping", 100000, "shopping", "2026-11-30", "mua áo"],
];

describe("parseExpense", () => {
  for (const [text, amount, category, date, note] of validRows) {
    test(`parses ${text}`, () => {
      expect(parseExpense(text, ctx())).toMatchObject({ kind: "draft", amount, category, date, note, future: date > "2026-11-30" });
    });
  }

  test("asks instead of guessing an unqualified small VND amount", () => {
    expect(parseExpense("ăn trưa 45", ctx())).toMatchObject({ kind: "needs-amount", draft: { category: "food", date: "2026-11-30", note: "ăn trưa" } });
  });
  test("date and time are not mistaken for money", () => {
    expect(parseExpense("chi phí ngày 15/11 cho ăn uống", ctx())).toBeNull();
    expect(parseExpense("ăn sáng lúc 9h", ctx())).toBeNull();
  });
  test("uses explicit currency, refuses mismatch and accepts matching currency", () => {
    expect(parseExpense("coffee $12.50", ctx("USD"))).toMatchObject({ kind: "draft", amount: 1250, category: "food" });
    expect(parseExpense("coffee $12.50", ctx("VND"))).toMatchObject({ kind: "wrong-currency", found: "USD" });
    expect(parseExpense("cà phê €9", ctx("USD"))).toMatchObject({ kind: "wrong-currency", found: "EUR" });
  });
  test("recognizes hashtag category and bounds the note", () => {
    expect(parseExpense("đi chơi 75k #fun với bạn", ctx())).toMatchObject({ kind: "draft", category: "fun", note: "đi chơi với bạn" });
    const result = parseExpense(`mua đồ 50k ${"a".repeat(250)}`, ctx());
    expect(result?.kind).toBe("draft");
    if (result?.kind === "draft") expect(result.note).toHaveLength(200);
  });
  test("a keyword inside a longer word is not a category or a date word", () => {
    expect(parseExpense("email 50k", ctx())).toMatchObject({ kind: "draft", category: "other", date: "2026-11-30", note: "email" });
    expect(parseExpense("sandal 50k", ctx())).toMatchObject({ kind: "draft", category: "other", note: "sandal" });
  });
  test("rejects values over the supported bound", () => {
    expect(parseExpense("mua đồ 2000 tỷ", ctx())).toMatchObject({ kind: "invalid-amount" });
  });
});
