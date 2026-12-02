import { describe, expect, test } from "bun:test";
import { BUILTIN_CATEGORY_LABEL_KEYS, categoryFilterIds, categoryLabelKey, signedMoney } from "./finance-display";
import { extraTranslations } from "./i18n";
import type { FinanceCategory } from "./finance-model";

const custom = (over: Partial<FinanceCategory> = {}): FinanceCategory => ({ id: "x_aaaaaaaa", scope: "expense", name: "Pets", archived: false, custom: true, ...over });

describe("signedMoney", () => {
  test("keeps the minus sign of a negative amount, which formatMoney itself refuses", () => {
    expect(signedMoney(-2683000, "VND", "vi-VN")).toBe("−2.683.000₫");
    expect(signedMoney(-1250, "USD", "en-US")).toBe("−$12.50");
  });

  test("shows positive and zero amounts without a sign", () => {
    expect(signedMoney(2683000, "VND", "vi-VN")).toBe("2.683.000₫");
    expect(signedMoney(0, "VND", "vi-VN")).toBe("0₫");
  });

  test("an unavailable total is a dash", () => {
    expect(signedMoney(null, "VND", "vi-VN")).toBe("—");
  });
});

describe("categoryLabelKey", () => {
  test("maps every built-in expense and income id to its dictionary key", () => {
    expect(categoryLabelKey("food")).toBe("Expense category: Food");
    expect(categoryLabelKey("other")).toBe("Expense category: Other");
    expect(categoryLabelKey("salary")).toBe("Salary");
    expect(categoryLabelKey("other-income")).toBe("Other income");
  });

  test("an unknown id falls back to Other instead of showing a raw id", () => {
    expect(categoryLabelKey("x_gone0000")).toBe("Expense category: Other");
  });
});

describe("category label translations", () => {
  test("every built-in category label key has a Vietnamese translation, so no English label reaches the screen", () => {
    expect(BUILTIN_CATEGORY_LABEL_KEYS.length).toBe(14);
    for (const key of BUILTIN_CATEGORY_LABEL_KEYS) expect(extraTranslations[key]).toBeDefined();
  });
});

describe("categoryFilterIds", () => {
  const categories = [custom(), custom({ id: "x_bbbbbbbb", scope: "income", name: "Gigs" }), custom({ id: "x_cccccccc", name: "Old", archived: true })];

  test("an expense filter offers only expense categories", () => {
    const ids = categoryFilterIds("expense", categories);
    expect(ids).toContain("food");
    expect(ids).toContain("x_aaaaaaaa");
    expect(ids).not.toContain("salary");
    expect(ids).not.toContain("x_bbbbbbbb");
  });

  test("an income filter offers only income categories", () => {
    const ids = categoryFilterIds("income", categories);
    expect(ids).toContain("salary");
    expect(ids).toContain("x_bbbbbbbb");
    expect(ids).not.toContain("food");
  });

  test("with no type both kinds are offered, and archived custom categories never are", () => {
    const ids = categoryFilterIds(null, categories);
    expect(ids).toContain("food");
    expect(ids).toContain("salary");
    expect(ids).not.toContain("x_cccccccc");
  });
});
