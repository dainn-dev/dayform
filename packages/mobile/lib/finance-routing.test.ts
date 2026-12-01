import { describe, expect, test } from "bun:test";
import { routeFinanceLocally } from "./finance-routing";
import { EMPTY_FINANCE_STATE, type FinanceStateV2 } from "./finance-model";
const state: FinanceStateV2 = { ...EMPTY_FINANCE_STATE, transactions: [{ id: "e_aaaaaaaa", type: "expense", amount: 45000, date: "2026-12-01", categoryId: "food", accountId: null, sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "", createdAt: "2026-12-01T03:00:00.000Z", updatedAt: "2026-12-01T03:00:00.000Z" }] };
const now = new Date(2026, 11, 1, 12);
describe("routeFinanceLocally", () => {
  test("answers supported finance questions locally", () => expect(routeFinanceLocally("tháng này chi bao nhiêu?", state, now, "VND").kind).toBe("answer"));
  test("consumes unsupported finance questions locally instead of allowing AI fallback", () => expect(routeFinanceLocally("tiền của tôi có đủ không?", state, now, "VND")).toEqual({ kind: "unsupported" }));
  test("does not consume expense recording utterances that need a confirmation", () => expect(routeFinanceLocally("ăn trưa 45k", state, now, "VND")).toEqual({ kind: "not-finance" }));
  test("does not consume ordinary schedule questions", () => expect(routeFinanceLocally("lịch hôm nay thế nào?", state, now, "VND")).toEqual({ kind: "not-finance" }));
});
