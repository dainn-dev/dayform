import { describe, expect, test } from "bun:test";
import { DEFAULT_EXPENSES_STATE, type Expense } from "./expenses";
import { acceptProposal, createProposal, EXPENSE_PROPOSAL_TTL_MS, proposalLive, type ExpenseProposal } from "./assistant-expense";

const now = new Date(2026, 10, 30, 14, 0);
const ctx = { currency: "VND" as const, now, state: DEFAULT_EXPENSES_STATE };
const ids = () => "e_aaaaaaaa";

describe("createProposal", () => {
  test("builds a proposal from a valid sentence", () => {
    expect(createProposal("ăn trưa 45k hôm qua", ctx, { newId: ids, at: 1000 })).toMatchObject({ kind: "proposal", proposal: { amount: 45000, category: "food", date: "2026-11-29", note: "ăn trưa", id: "e_aaaaaaaa" } });
  });
  test("a sentence without an amount is none", () => expect(createProposal("mua sữa", ctx, { newId: ids, at: 0 })).toEqual({ kind: "none" }));
  test("clarifications never make a proposal", () => {
    expect(createProposal("ăn trưa 45", ctx, { newId: ids, at: 0 }).kind).toBe("needs-amount");
    expect(createProposal("lunch $12", ctx, { newId: ids, at: 0 }).kind).toBe("wrong-currency");
    expect(createProposal("ăn 9999999999999k", ctx, { newId: ids, at: 0 }).kind).toBe("invalid-amount");
  });
  test("a question is not a record", () => expect(createProposal("tháng này tôi chi bao nhiêu cho ăn uống", ctx, { newId: ids, at: 0 })).toEqual({ kind: "none" }));
});

describe("proposal lifetime and acceptance", () => {
  const made = createProposal("ăn trưa 45k", ctx, { newId: ids, at: 1000 });
  if (made.kind !== "proposal") throw new Error("setup");
  const proposal: ExpenseProposal = made.proposal;

  test("lives for the ttl and then expires", () => {
    expect(proposalLive(proposal, 1000 + EXPENSE_PROPOSAL_TTL_MS - 1)).toBe(true);
    expect(proposalLive(proposal, 1000 + EXPENSE_PROPOSAL_TTL_MS)).toBe(false);
  });
  test("accepting a live proposal returns the expense once", () => {
    expect(acceptProposal(proposal, 2000, "2026-11-30T07:00:00.000Z")).toEqual<Expense>({ id: "e_aaaaaaaa", amount: 45000, date: "2026-11-30", category: "food", note: "ăn trưa", createdAt: "2026-11-30T07:00:00.000Z" });
  });
  test("an expired proposal cannot be accepted", () => expect(acceptProposal(proposal, 1000 + EXPENSE_PROPOSAL_TTL_MS + 1, "2026-11-30T07:00:00.000Z")).toBeNull());
});
