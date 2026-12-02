import { describe, expect, test } from "bun:test";
import { FINANCE_ANSWER_KEYS, answerFinanceQuestion, isFinanceQuestion } from "./finance-intent";
import { vi } from "./i18n/expenses";
import { systemPrompt } from "./ai-prompt";
import { TOOL_DEFINITIONS } from "./ai-tools";
import { EMPTY_FINANCE_STATE, type FinanceAccount, type FinanceBudget, type FinanceStateV2, type FinanceTransaction } from "./finance-model";
import { formatMoney } from "./money";

const NOW = new Date(2026, 11, 15, 12, 0);
const STAMP = "2026-12-01T03:00:00.000Z";
const cash: FinanceAccount = { id: "a_aaaaaaaa", name: "Ví tiền", type: "wallet", openingBalance: 100000, archived: false, createdAt: STAMP, updatedAt: STAMP };
const row = (over: Partial<FinanceTransaction> = {}): FinanceTransaction => ({ id: "e_aaaaaaaa", type: "expense", amount: 30000, date: "2026-12-01", categoryId: "food", accountId: "a_aaaaaaaa", sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "", createdAt: STAMP, updatedAt: STAMP, ...over });
const budget: FinanceBudget = { id: "b_202612_food", categoryId: "food", month: "2026-12", limit: 100000, thresholds: [80, 100], acknowledged: [], createdAt: STAMP, updatedAt: STAMP };
const state: FinanceStateV2 = { ...EMPTY_FINANCE_STATE, accounts: [cash], transactions: [row(), row({ id: "i_aaaaaaaa", type: "income", amount: 50000, categoryId: "salary" })], budgets: [budget] };
const amount = (n: number) => formatMoney(n, "VND", "vi-VN");

describe("isFinanceQuestion", () => {
  test("recognizes money, account and budget questions but not a spend record or schedule question", () => {
    expect(isFinanceQuestion("tháng này thu nhập bao nhiêu?", state)).toBe(true);
    expect(isFinanceQuestion("số dư ví tiền bao nhiêu?", state)).toBe(true);
    expect(isFinanceQuestion("số dư tài khoản bao nhiêu?", state)).toBe(true);
    expect(isFinanceQuestion("ngân sách ăn uống còn bao nhiêu?", state)).toBe(true);
    expect(isFinanceQuestion("tiền của tôi có đủ không?", state)).toBe(true);
    expect(isFinanceQuestion("tài chính của tôi thế nào?", state)).toBe(true);
    expect(isFinanceQuestion("Can I afford rent this month?", state)).toBe(true);
    expect(isFinanceQuestion("Do I have enough money for rent?", state)).toBe(true);
    expect(isFinanceQuestion("ăn trưa 45k", state)).toBe(false);
    expect(isFinanceQuestion("chi 45k tiền xăng", state)).toBe(false);
    expect(isFinanceQuestion("lịch hôm nay thế nào?", state)).toBe(false);
  });
});

describe("answerFinanceQuestion", () => {
  test("answers income, net cash flow and category expense from the shared report", () => {
    expect(answerFinanceQuestion("tháng này thu nhập bao nhiêu?", state, NOW, "VND")).toEqual({ kind: "answer", key: "Finance income for period: {amount}.", vars: { amount: amount(50000) } });
    expect(answerFinanceQuestion("dòng tiền tháng này bao nhiêu?", state, NOW, "VND")).toEqual({ kind: "answer", key: "Finance net cash flow for period: {amount}.", vars: { amount: amount(20000) } });
    expect(answerFinanceQuestion("tháng này chi ăn uống bao nhiêu?", state, NOW, "VND")).toEqual({ kind: "answer", key: "Finance category spending for period: {category}, {amount}.", vars: { category: "Expense category: Food", amount: amount(30000) } });
  });

  test("answers budget remaining locally and no longer answers account balances", () => {
    expect(answerFinanceQuestion("ngân sách ăn uống còn bao nhiêu?", state, NOW, "VND")).toEqual({ kind: "answer", key: "Finance budget remaining: {category}, {amount}.", vars: { category: "Expense category: Food", amount: amount(70000) } });
    expect(answerFinanceQuestion("số dư Ví tiền bao nhiêu?", state, NOW, "VND")).toEqual({ kind: "unsupported" });
    expect(answerFinanceQuestion("số dư tài khoản bao nhiêu?", state, NOW, "VND")).toEqual({ kind: "unsupported" });
  });

  test("keeps unsupported finance questions local", () => {
    expect(answerFinanceQuestion("tiền của tôi có đủ không?", state, NOW, "VND")).toEqual({ kind: "unsupported" });
  });
});

describe("finance answer copy", () => {
  test("every answer key has a Vietnamese translation with the same placeholders", () => {
    const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
    for (const key of FINANCE_ANSWER_KEYS) {
      expect(vi[key]).toBeDefined();
      expect(holes(vi[key])).toEqual(holes(key));
    }
  });
});

describe("finance privacy boundary", () => {
  test("AI prompt and tool definitions contain no finance data, read tools or write tools", () => {
    const prompt = systemPrompt({ name: "Leo", language: "en", now: NOW, weekStart: "mon" });
    expect(prompt).not.toContain("Ví tiền");
    expect(prompt).not.toContain("45.000");
    const names = TOOL_DEFINITIONS.map(tool => tool.function.name);
    for (const forbidden of ["list_finance", "finance_summary", "list_expenses", "expense_summary", "add_expense", "set_budget", "list_accounts"]) expect(names).not.toContain(forbidden);
  });
});
