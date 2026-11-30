# Expense Assistant Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable Leo to record expenses and answer supported spending questions locally from typed or spoken sentences, with explicit confirmation before writes.

**Architecture:** Keep expense intent/query logic pure in `lib/expense-intent.ts`. Add a minimal AsyncStorage JSON-store context following Goals, then a dedicated assistant hook owns a 90-second pending proposal and confirmed write. Route both typed and recognized voice utterances through local expense handling before AI forwarding, while retaining existing task/period flows.

**Tech Stack:** Expo React Native, TypeScript, Bun tests, Zod, AsyncStorage, existing `createJsonStore`, existing Expo/Soniox voice and TTS flows.

**Spec:** `docs/superpowers/specs/2026-11-30-expenses-phase-2-assistant-design.md`

## Global Constraints

- Expense text, amounts, notes, categories, and query results stay on device; never send them to the AI provider.
- An expense write requires an explicit yes; decline, cancellation, expiration, read-lock, or failed persistence must not write or claim success.
- Existing expense key is `dayform.expenses.v1`; corrupt-copy prefix is `dayform.expenses.corrupt.`; date keys are local `YYYY-MM-DD`.
- Use exact integer money values and `formatMoney`; no floating-point conversion or silent currency conversion.
- No expense page, backup/recovery integration, AI tools, new dependency, or native voice module in this phase.
- Reuse the existing voice capture and yes/no recognition; do not add a second microphone pipeline.
- English strings are dictionary keys; provide Vietnamese translations for every new visible string.
- Do not edit `lib/ai-tools.ts`.

## Review Focus

- A question mentioning an amount/category is routed to local query, never mistaken for a record — test question precedence over recording intent.
- A record sentence without money stays task-eligible — test `mua sữa` and explicit spend verbs without amounts.
- Empty/ambiguous VND amount and wrong currency cannot be confirmed — test each parser outcome as non-writable.
- A proposal that expires or is replaced cannot be accepted later — test stale proposal identity/timeout behavior.
- Expense data remains local with AI chat enabled — test routing short-circuits before `chat.send` for supported queries and expense proposals.

---

### Task 1: Pure Expense Intent and Local Query

**Files:**
- Create: `packages/mobile/lib/expense-intent.ts`
- Create: `packages/mobile/lib/expense-intent.test.ts`

**Interfaces:**
- Consumes: `parseExpense(text, context)` and `ExpensesState` from `expenses.ts`.
- Produces:
  - `classifyExpenseIntent(text: string, context: ExpenseParseContext): ExpenseIntentResult`
  - `answerExpenseQuery(text: string, state: ExpensesState, now: Date): ExpenseQueryResult | null`
  - `ExpenseIntentResult` distinguishes `question`, `record`, `not-expense`, and parser clarification outcomes. Questions take precedence. Record requires a parsed draft; no amount returns `not-expense` for compatibility with task add.
  - `ExpenseQueryResult` is structured (`kind: "today-total" | "month-total" | "category-month-total"`, `amount`, `category?`, `currency`) and has no UI strings; formatting belongs at assistant boundary.

- [ ] **Step 1: Write failing tests** for question precedence with numeric/category words, explicit spend wording with no amount (`mua sữa` -> not-expense), valid recording, `needs-amount`, wrong currency, today total, month total, category month total, empty data, custom category, and unknown category fallback.
- [ ] **Step 2: Run focused tests and confirm failure.** Run from `packages/mobile`: `bun test lib/expense-intent.test.ts`; expected failure because module/API is not implemented.
- [ ] **Step 3: Implement the pure classifier and queries.** Use `monthTotal`, `totalsByCategory`, `resolveExpenseCategory`, and local date helpers from `expenses.ts`/`planner.ts`; avoid duplicating math. Recognize only clear supported question forms, returning `null` for unsupported questions.
- [ ] **Step 4: Run focused tests.** Run `bun test lib/expense-intent.test.ts lib/expense-parse.test.ts`; expected all pass.

### Task 2: Minimal Expense Persistence Context

**Files:**
- Create: `packages/mobile/lib/expenses-context.tsx`
- Create: `packages/mobile/lib/expenses-context.test.ts` (or a pure store test if context rendering is not supported)
- Modify: `packages/mobile/app/_layout.tsx` to mount provider in the existing provider chain

**Interfaces:**
- Consumes: `ExpensesState`, `DEFAULT_EXPENSES_STATE`, `parseExpensesText`, `addExpense`, `createJsonStore`, and `ActionResult` patterns from `goals-context.tsx`.
- Produces: `EXPENSES_KEY`, `EXPENSES_CORRUPT_PREFIX`, `ExpensesContextValue`, `ExpensesProvider`, and `useExpenses()`.
- Context exposes `items`, `categories`, `ready`, `saveError`, `locked`, and `add(expense): Promise<ActionResult<ExpenseFailure>>`; outside provider, return empty state and a refused/locked action.
- Persistence shape stays `{ items: Expense[], categories: ExpenseCategory[] }`; parser must preserve read-lock and corrupt-copy semantics. No currency setting is introduced; use VND for parsed natural-language amounts in this phase, consistent with the spec's intended default and existing parser context contract.

- [ ] **Step 1: Write failing tests** for default state before load, loading stored state, successful add, corrupt/failed read preventing writes, failed set preserving committed state, and duplicate add not duplicating an expense.
- [ ] **Step 2: Run focused tests and confirm failure.** Run `bun test lib/expenses-context.test.ts`; expected missing module/API.
- [ ] **Step 3: Implement context** by mirroring Goals' provider lifecycle: initialize one `createJsonStore`, call `load()` in effect, `dispose()` on cleanup, subscribe with `useSyncExternalStore`, and call `store.apply(state => addExpense(state, expense))`.
- [ ] **Step 4: Mount provider** in `_layout.tsx` around the route tree without changing existing provider ordering semantics.
- [ ] **Step 5: Run context/store and existing expense tests.** Run `bun test lib/expenses-context.test.ts lib/expenses.test.ts`; expected pass.

### Task 3: Assistant Expense Proposal Hook

**Files:**
- Create: `packages/mobile/components/assistant/use-assistant-expense.ts`
- Create: `packages/mobile/lib/assistant-expense.test.ts` (extract pure proposal transition logic here if React hook testing is unavailable)

**Interfaces:**
- Consumes: `useExpenses()`, `useSettings()`, `useLanguage()`, `parseExpense`, `classifyExpenseIntent`, and `formatMoney`.
- Produces: `useAssistantExpense()` with `pending`, `propose(text): ExpenseProposalResult`, `answer(yes): Promise<boolean>`, and `cancel()`.
- `ExpenseProposal` contains generated `id`, `amount`, `currency`, `category`, `date`, `note`, and localized display `parts`; one pending proposal expires after 90,000 ms.
- `propose` returns `"none" | "needs-amount" | "wrong-currency" | "invalid-amount" | ExpenseProposal`; only a valid `draft` sets pending state. `answer(true)` writes only the still-current proposal once; all other outcomes resolve false without a write.

- [ ] **Step 1: Write failing tests** for valid proposal, needs-amount/wrong-currency/invalid-amount not creating pending, accept writes once, decline/cancel do not write, timeout clears pending, and stale/repeated answer cannot write twice.
- [ ] **Step 2: Run focused tests and confirm failure.** Run `bun test lib/assistant-expense.test.ts`; expected missing transition/API.
- [ ] **Step 3: Implement hook and pure transitions.** Mirror `useAssistantAdd`'s 90-second expiry and pending ref pattern, but use an expense-specific proposal and `add` action. Ensure title/note strings are rendered as values, never treated as translation keys.
- [ ] **Step 4: Run focused tests.** Run `bun test lib/assistant-expense.test.ts lib/expense-intent.test.ts`; expected pass.

### Task 4: Leo Typed and Voice Routing

**Files:**
- Modify: `packages/mobile/components/assistant/AssistantOverlay.tsx`
- Modify: `packages/mobile/lib/i18n/assistant.ts`
- Modify: `packages/mobile/lib/language.tsx` only if the assistant dictionary is not already registered there
- Test: pure routing tests alongside `expense-intent.test.ts`; manual UI/voice verification required

**Interfaces:**
- Consumes: `useAssistantExpense()` and `ExpenseIntentResult`/`ExpenseQueryResult`.
- Produces: shared local expense handler used by `handleHeard` and `ChatSheet.onSend`; a separate `finishExpense(yes)` that resolves only the expense proposal; a question-menu action “Add an expense”.

- [ ] **Step 1: Add/update pure routing tests** proving period intent remains first, supported expense questions and valid expense records short-circuit AI forwarding, non-expense utterances continue to existing paths, and question numbers do not become records.
- [ ] **Step 2: Run tests to verify failures.** Run `bun test lib/expense-intent.test.ts`; expected routing behavior assertions fail until the pure route helper exists. If routing logic stays component-local, test extracted pure helper instead of rendering native UI.
- [ ] **Step 3: Implement local route helper** and call it from both recognized voice (`handleHeard`) and typed send. Preserve existing period and AI/task branches for all unhandled input.
- [ ] **Step 4: Add pending-expense presentation and confirmation** with separate Yes/No handlers. Existing spoken yes/no dispatch must resolve the active expense proposal and never a stale task/expense proposal.
- [ ] **Step 5: Add “Add an expense” question-menu entry.** Close/dismiss the menu as appropriate and initiate existing `captureOnce()`; if capture cannot begin, show localized direction to type or enable microphone permission. Still require proposal confirmation.
- [ ] **Step 6: Add all English keys and Vietnamese translations** for proposal summary, clarification, question answers, failure, menu entry, and confirmations. User-authored note/category values remain unmodified.
- [ ] **Step 7: Verify integration** with focused unit tests, full mobile tests, and typecheck. Manually verify a typed proposal, spoken proposal + spoken yes/no, local query with AI on, and unrelated task/period behavior.

### Task 5: Full Verification and Review

**Files:**
- No planned source changes unless verification exposes a defect.

- [ ] **Step 1: Run focused feature tests.** From `packages/mobile`, run `bun test lib/expense-parse.test.ts lib/expenses.test.ts lib/expense-intent.test.ts lib/assistant-expense.test.ts lib/expenses-context.test.ts`; expected all pass.
- [ ] **Step 2: Run full mobile suite.** Run `bun test`; expected all existing and new tests pass.
- [ ] **Step 3: Run mobile typecheck.** Run `bun run typecheck` from `packages/mobile`; expected app and test TypeScript programs pass.
- [ ] **Step 4: Run lint for changed mobile files** using the repository-supported command; report existing unrelated failures separately.
- [ ] **Step 5: Request code review** of the complete diff, including privacy/routing review; fix any confirmed high-severity issues and rerun affected checks.
- [ ] **Step 6: Manual verification** on device/emulator for the acceptance cases in the spec, especially local-only routing with AI chat enabled and voice confirmation.
