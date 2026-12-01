import { answerFinanceQuestion, isFinanceQuestion, type FinanceAnswer } from "./finance-intent";
import type { FinanceStateV2 } from "./finance-model";
import type { Currency } from "./money";

export type FinanceRouteResult = { kind: "not-finance" } | { kind: "unsupported" } | FinanceAnswer;

/** A finance question is either answered locally or deliberately consumed; it must never fall through to AI chat. */
export function routeFinanceLocally(text: string, state: FinanceStateV2, now: Date, currency: Currency, locale?: string): FinanceRouteResult {
  if (!isFinanceQuestion(text, state)) return { kind: "not-finance" };
  const result = answerFinanceQuestion(text, state, now, currency, locale);
  return result.kind === "unsupported" ? { kind: "unsupported" } : result;
}
