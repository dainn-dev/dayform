import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string): string => readFileSync(join(import.meta.dir, "..", file), "utf8");

describe("Expenses UX fixes", () => {
  test("reports show a negative net with its sign and never format a total through Math.abs", () => {
    const reports = read("components/expenses/ReportsSection.tsx");
    expect(reports).toContain("signedMoney");
    expect(reports).not.toContain("Math.abs(value)");
  });

  test("report periods sit on one horizontally scrolling row instead of wrapping onto several", () => {
    const reports = read("components/expenses/ReportsSection.tsx");
    expect(reports).toContain("horizontal");
    expect(reports).not.toContain("<View style={s.chips}>{PRESETS.map");
  });

  test("filter categories are translated labels limited to the chosen type, never raw ids", () => {
    const filters = read("components/expenses/TransactionFilters.tsx");
    expect(filters).toContain("categoryFilterIds");
    expect(filters).toContain("categoryLabelKey");
    expect(filters).not.toContain("BUILTIN_CATEGORIES");
    expect(filters).not.toContain("t(id)");
  });

  test("a transaction row names its category instead of repeating the date under the day heading", () => {
    const list = read("components/expenses/TransactionList.tsx");
    expect(list).toContain("categoryLabelKey");
    expect(list).not.toContain("{item.date}</AppText>");
  });

  test("the overview aligns three one-line stats, flags a negative net, and shows top categories and recent transactions", () => {
    const overview = read("components/expenses/FinanceOverview.tsx");
    expect(overview).toContain("alignItems: \"flex-start\"");
    expect(overview).toContain("numberOfLines={1}");
    expect(overview).toContain('t("Net")');
    expect(overview).toContain("topCategories");
    expect(overview).toContain("recent");
    expect(overview).toContain("categoryLabelKey");
    expect(overview).toContain("signedMoney");
  });

  test("quick add is one compact row with no disabled button and no English hashtag hint", () => {
    const content = read("components/expenses/ExpensesContent.tsx");
    expect(content).not.toContain("#transport");
    expect(content).not.toContain("disabled={!value.trim()}");
  });

  test("the toolbar has a short search hint and a visible Filters button with an icon", () => {
    const list = read("components/expenses/TransactionList.tsx");
    expect(list).toContain('t("Search transactions")');
    expect(list).not.toContain('t("Search note or merchant")');
    expect(list).toContain('icon="options-outline"');
    expect(list).toContain('variant={count > 0 ? "primary" : "secondary"}');
  });
});
