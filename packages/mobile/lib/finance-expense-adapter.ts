import type { Expense, ExpenseCategory, ExpensesState } from "./expenses";
import type { FinanceStateV2, FinanceTransaction } from "./finance-model";

/** Temporary bridge while the on-device expense parser and assistant answers still consume `ExpensesState`. */
export function transactionToExpense(transaction: FinanceTransaction): Expense | null {
  if (transaction.type !== "expense" || transaction.categoryId === null) return null;
  return { id: transaction.id, amount: transaction.amount, date: transaction.date, category: transaction.categoryId, note: transaction.note, createdAt: transaction.createdAt };
}

export function expenseToTransaction(expense: Expense, accountId: string | null = null): FinanceTransaction {
  return {
    id: expense.id, type: "expense", amount: expense.amount, date: expense.date, categoryId: expense.category, accountId,
    sourceAccountId: null, destinationAccountId: null, note: expense.note, merchant: "", createdAt: expense.createdAt, updatedAt: expense.createdAt,
  };
}

export function expensesView(state: FinanceStateV2): ExpensesState {
  const items = state.transactions.flatMap(transaction => {
    const expense = transactionToExpense(transaction);
    return expense === null ? [] : [expense];
  });
  const categories: ExpenseCategory[] = state.categories.flatMap(category => (
    category.custom && category.scope === "expense" && category.name !== null ? [{ id: category.id, name: category.name }] : []
  ));
  return { items, categories };
}
