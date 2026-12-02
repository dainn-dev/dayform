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

  test("the Accounts component file is gone", () => {
    expect(() => read("components/expenses/AccountsSection.tsx")).toThrow();
  });
});
