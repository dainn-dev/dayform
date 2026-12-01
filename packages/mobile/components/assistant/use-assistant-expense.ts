import { useCallback, useEffect, useRef, useState } from "react";
import { acceptProposal, createProposal, EXPENSE_PROPOSAL_TTL_MS, type ExpenseProposal, type ExpenseProposalResult } from "../../lib/assistant-expense";
import { generateExpenseId, type ExpensesState } from "../../lib/expenses";
import { expenseToTransaction, expensesView } from "../../lib/finance-expense-adapter";
import { useFinance } from "../../lib/finance-context";
import { useLanguage } from "../../lib/language";
import { formatMoney } from "../../lib/money";
import { useSettings } from "../../lib/settings-context";

/** English dictionary keys of the built-in expense categories (custom names are user content and never translated). */
const BUILTIN_LABELS: Readonly<Record<string, string>> = { food: "Food", transport: "Transport", home: "Home", shopping: "Shopping", health: "Health", fun: "Fun", other: "Other" };

/** A proposal plus the display pieces (amount, category, day) that are read out and shown. */
export type PendingExpense = ExpenseProposal & { parts: string[] };
export type ExpensePropose = Exclude<ExpenseProposalResult, { kind: "proposal" }> | { kind: "proposal"; proposal: PendingExpense };

/**
 * Recording an expense by talking to the assistant: the sentence is read on the device, shown and read out, and written
 * only after a yes. One proposal at a time; it expires, and an expired or replaced one can never be written.
 */
export function useAssistantExpense() {
  const finance = useFinance();
  const { settings } = useSettings();
  const { locale, t } = useLanguage();
  const [pending, setPending] = useState<PendingExpense | null>(null);
  const pendingRef = useRef<PendingExpense | null>(null);

  const hold = useCallback((next: PendingExpense | null) => {
    pendingRef.current = next;
    setPending(next);
  }, []);

  useEffect(() => {
    if (pending === null) return undefined;
    const remaining = Math.max(0, EXPENSE_PROPOSAL_TTL_MS - (Date.now() - pending.createdAtMs));
    const timer = setTimeout(() => hold(null), remaining);
    return () => clearTimeout(timer);
  }, [pending, hold]);

  const propose = useCallback((text: string): ExpensePropose => {
    const state: ExpensesState = expensesView(finance.state);
    const currency = settings.expenses.currency;
    const result = createProposal(text, { currency, now: new Date(), state }, { newId: generateExpenseId, at: Date.now() });
    if (result.kind !== "proposal") return result;
    const custom = state.categories.find(item => item.id === result.proposal.category)?.name;
    const category = custom ?? t(BUILTIN_LABELS[result.proposal.category] ?? "Other");
    const day = new Date(`${result.proposal.date}T12:00:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
    const proposal: PendingExpense = { ...result.proposal, parts: [formatMoney(result.proposal.amount, currency, locale), category, day] };
    hold(proposal);
    return { kind: "proposal", proposal };
  }, [finance.state, settings.expenses.currency, locale, t, hold]);

  /** Resolves true only when the expense was saved. A "no", an expired proposal or a refused write resolve false. */
  const answer = useCallback(async (yes: boolean): Promise<boolean> => {
    const current = pendingRef.current;
    hold(null);
    if (!yes || current === null) return false;
    const expense = acceptProposal(current, Date.now(), new Date().toISOString());
    if (expense === null) return false;
    const activeAccounts = finance.accounts.filter(account => !account.archived);
    const accountId = activeAccounts.length === 1 ? activeAccounts[0].id : null;
    return (await finance.addTransaction(expenseToTransaction(expense, accountId), { allowUnassigned: accountId === null })).ok;
  }, [finance, hold]);

  const cancel = useCallback(() => hold(null), [hold]);

  return { pending, propose, answer, cancel };
}
