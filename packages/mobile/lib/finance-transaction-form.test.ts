import { describe, expect, test } from "bun:test";
import { buildTransactionFromForm } from "./finance-transaction-form";
import type { FinanceTransaction } from "./finance-model";

const NOW = "2026-12-02T03:00:00.000Z";
const CREATED = "2026-12-01T03:00:00.000Z";
const existing = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 1000, date: "2026-12-01", categoryId: "food", accountId: "a_oldaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "Cafe", createdAt: CREATED, updatedAt: CREATED, ...over });
const input = (over: Partial<Parameters<typeof buildTransactionFromForm>[0]> = {}) => ({ id: "e_newaaaaa", type: "expense" as const, amount: 4500, date: "2026-12-02", categoryId: "transport", note: "Taxi", merchant: "Grab", ...over });

describe("buildTransactionFromForm", () => {
  test("builds a new expense without any account reference", () => {
    expect(buildTransactionFromForm(input(), null, NOW)).toEqual({ id: "e_newaaaaa", type: "expense", amount: 4500, date: "2026-12-02", categoryId: "transport", accountId: null, sourceAccountId: null, destinationAccountId: null, note: "Taxi", merchant: "Grab", createdAt: NOW, updatedAt: NOW });
  });

  test("builds a new income without any account reference", () => {
    expect(buildTransactionFromForm(input({ id: "i_newaaaaa", type: "income", categoryId: "salary" }), null, NOW)).toMatchObject({ type: "income", categoryId: "salary", accountId: null, sourceAccountId: null, destinationAccountId: null });
  });

  test("keeps the hidden account reference, id and creation time when editing an existing row", () => {
    expect(buildTransactionFromForm(input({ id: "e_aaaaaaaa", amount: 2000 }), existing(), NOW)).toMatchObject({ id: "e_aaaaaaaa", amount: 2000, accountId: "a_oldaaaaa", createdAt: CREATED, updatedAt: NOW });
  });

  test("never edits or creates a transfer", () => {
    expect(buildTransactionFromForm(input({ type: "transfer" as never }), null, NOW)).toBeNull();
    expect(buildTransactionFromForm(input(), existing({ id: "t_aaaaaaaa", type: "transfer", categoryId: null, accountId: null, sourceAccountId: "a_aaaaaaaa", destinationAccountId: "a_bbbbbbbb" }), NOW)).toBeNull();
  });

  test("rejects a missing category or a non-positive amount", () => {
    expect(buildTransactionFromForm(input({ categoryId: "" }), null, NOW)).toBeNull();
    expect(buildTransactionFromForm(input({ amount: 0 }), null, NOW)).toBeNull();
  });
});
