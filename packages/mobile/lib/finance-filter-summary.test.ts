import { describe, expect, test } from "bun:test";
import { activeFilterCount, filterSummary } from "./finance-filter-summary";
import type { FinanceTransactionQuery } from "./finance-query";

const month = "2026-12-15";
const base: FinanceTransactionQuery = { text: "", from: "2026-12-01", to: "2026-12-31", type: null, categoryId: null, sort: "date-newest" };

describe("expense filter summary", () => {
  test("the default selected month has no active filters", () => {
    expect(activeFilterCount(base, month)).toBe(0);
    expect(filterSummary(base, month)).toEqual([]);
  });

  test("counts and summarises text, type, category, custom dates and sort in a fixed order", () => {
    const query: FinanceTransactionQuery = { text: " cà phê ", from: "2026-12-05", to: null, type: "expense", categoryId: "food", sort: "amount-high" };
    expect(activeFilterCount(query, month)).toBe(5);
    expect(filterSummary(query, month)).toEqual([
      { kind: "text", value: "cà phê" },
      { kind: "type", value: "expense" },
      { kind: "category", value: "food" },
      { kind: "dates", value: "2026-12-05 — …" },
      { kind: "sort", value: "amount-high" },
    ]);
  });

  test("whitespace-only search and the month's own range are not filters", () => {
    expect(activeFilterCount({ ...base, text: "   " }, month)).toBe(0);
    expect(activeFilterCount({ ...base, from: "2026-12-01", to: "2026-12-31" }, "2026-12-30")).toBe(0);
  });

  test("a range from another month counts as one date filter", () => {
    expect(activeFilterCount({ ...base, from: "2026-11-30", to: "2026-12-31" }, month)).toBe(1);
  });
});
