import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = [
  "components/expenses/ExpensesContent.tsx",
  "components/expenses/FinanceOverview.tsx",
  "components/expenses/ReportsSection.tsx",
  "components/expenses/TransactionEditor.tsx",
  "components/expenses/TransactionFilters.tsx",
  "components/expenses/TransactionList.tsx",
  "components/expenses/FinanceExportButton.tsx",
];
const FORBIDDEN = ["AccountsSection", "Account balances", "All accounts", "Unassigned account", "\"Transfer\"", "From account", "To account", "Add an active account first", "accountId", "sourceAccountId", "destinationAccountId"];
const read = (file: string): string => readFileSync(join(import.meta.dir, "..", file), "utf8");

describe("Expenses UI has no account or transfer concept", () => {
  for (const file of FILES) {
    test(`${file} shows no account or transfer wording or fields`, () => {
      const source = read(file);
      for (const text of FORBIDDEN) expect(source.includes(text)).toBe(false);
    });
  }

  test("the compact layout puts filters in a sheet, uses one section control and floats the add action", () => {
    const list = read("components/expenses/TransactionList.tsx");
    const content = read("components/expenses/ExpensesContent.tsx");
    expect(content).toContain("SectionTabs");
    expect(content).not.toContain("SECTIONS.map(item => <Chip");
    expect(list).toContain("TransactionFilterSheet");
    expect(content).not.toContain("FloatingAddButton");
    expect(list).toContain('icon="add"');
    expect(list).not.toContain("CategoryFilter");
    expect(list).not.toContain("<Button label={t(\"New transaction\")}");
    expect(list).not.toContain("<FinanceExportButton");
    expect(read("components/expenses/TransactionFilterSheet.tsx")).toContain("<FinanceExportButton");
    expect(read("components/expenses/FinanceOverview.tsx")).toContain("flexDirection: \"row\"");
  });

  test("the Accounts component file is gone", () => {
    expect(() => read("components/expenses/AccountsSection.tsx")).toThrow();
  });
});
