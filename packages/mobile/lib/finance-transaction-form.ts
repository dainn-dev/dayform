import type { FinanceTransaction } from "./finance-model";

export type TransactionFormInput = {
  id: string;
  type: "expense" | "income";
  amount: number;
  date: string;
  categoryId: string;
  note: string;
  merchant: string;
};

/**
 * One expense or income from the form. A new row never gets an account; an edited row keeps the account reference it
 * already stored (hidden from the product), so editing never rewrites history. Transfers are never built here.
 */
export function buildTransactionFromForm(input: TransactionFormInput, existing: FinanceTransaction | null, now: string): FinanceTransaction | null {
  if ((input.type as string) !== "expense" && (input.type as string) !== "income") return null;
  if (existing !== null && existing.type === "transfer") return null;
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || input.categoryId === "") return null;
  return {
    id: existing?.id ?? input.id, type: input.type, amount: input.amount, date: input.date, categoryId: input.categoryId,
    accountId: existing?.accountId ?? null, sourceAccountId: null, destinationAccountId: null,
    note: input.note, merchant: input.merchant, createdAt: existing?.createdAt ?? now, updatedAt: now,
  };
}
