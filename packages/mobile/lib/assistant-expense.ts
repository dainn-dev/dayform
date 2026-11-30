import { classifyExpenseIntent, type ExpenseIntentResult } from "./expense-intent";
import type { Expense } from "./expenses";
import type { ExpenseParseContext } from "./expense-parse";

/** How long a proposal waits for a yes before it is dropped (same as a task proposal). */
export const EXPENSE_PROPOSAL_TTL_MS = 90_000;

export type ExpenseProposal = { id: string; amount: number; category: string; date: string; note: string; createdAtMs: number };

export type ExpenseProposalResult =
  | { kind: "none" }
  | { kind: "proposal"; proposal: ExpenseProposal }
  | Extract<ExpenseIntentResult, { kind: "needs-amount" | "wrong-currency" | "invalid-amount" }>;

/** Only a sentence with a readable amount becomes a proposal; clarifications and questions never do. */
export function createProposal(text: string, context: ExpenseParseContext, options: { newId: () => string; at: number }): ExpenseProposalResult {
  const intent = classifyExpenseIntent(text, context);
  if (intent.kind === "question" || intent.kind === "not-expense") return { kind: "none" };
  if (intent.kind !== "record") return intent;
  const { amount, category, date, note } = intent.draft;
  return { kind: "proposal", proposal: { id: options.newId(), amount, category, date, note, createdAtMs: options.at } };
}

export function proposalLive(proposal: ExpenseProposal, now: number): boolean {
  return now - proposal.createdAtMs < EXPENSE_PROPOSAL_TTL_MS;
}

/** The expense to write, or null when the proposal has expired. */
export function acceptProposal(proposal: ExpenseProposal, now: number, createdAt: string): Expense | null {
  if (!proposalLive(proposal, now)) return null;
  return { id: proposal.id, amount: proposal.amount, date: proposal.date, category: proposal.category, note: proposal.note, createdAt };
}
