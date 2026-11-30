# Expense assistant — Phase 2 design

Status: design approved in conversation; awaiting written-spec review.

## Intent

Let Leo record and answer questions about expenses entirely on-device, by typed sentence or the existing voice interaction. Leo must read back a proposed expense and wait for an explicit yes before writing it.

## Scope

This phase adds only the assistant conversation integration for the expense foundation already present in `packages/mobile/lib/expense-parse.ts`, `expenses.ts`, and `money.ts`.

Included:

- Detect expense-recording intents from text or a recognized voice utterance.
- Parse a sentence with `parseExpense`; present a proposal, or ask for clarification when an amount is ambiguous/invalid or currency differs.
- Persist only after the user confirms; decline, cancel, or expiration must not write.
- Answer supported expense questions locally using the persisted expense data, before any AI-chat forwarding.
- Add an “Add an expense” entry to Leo’s existing question menu.
- Reuse the existing microphone/voice capture and yes/no recognition; do not add another speech-recognition implementation.
- Add English-keyed UI copy and Vietnamese translations, plus pure unit tests for intent/query behavior.

Not included:

- Expense page/route, expense persistence provider/context, or Personal settings navigation. These are not present yet and remain separate work.
- Expense AI tools, expense disclosure to an AI provider, or changes to `lib/ai-tools.ts`.
- Backup, recovery, snapshots, budgets, recurring expenses, or general task-flow redesign.
- New voice permissions, dependencies, or native speech modules.

## Existing integration points

- `lib/expense-parse.ts`: pure parser; `parseExpense(text, context)` consumes currency, local `now`, and `ExpensesState` and returns a draft, needs-amount, wrong-currency, invalid-amount, or null.
- `lib/expenses.ts`: immutable pure expense operations and `ExpensesState` types. It does not currently provide persistence/context.
- `components/assistant/AssistantOverlay.tsx`: current local task-add flow and `handleHeard` voice routing; typed chat sends directly to AI except for the period question.
- `components/assistant/use-assistant-add.ts`: reference for expiring proposal + explicit answer before mutation.
- `components/assistant/use-voice.ts` and the existing Soniox glue: one shared voice pipeline; recognized utterances reach `handleHeard`.
- `lib/voice-command.ts`: yes/no parsing used for spoken confirmations.
- `lib/i18n/assistant.ts` and `lib/language.tsx`: English dictionary keys and Vietnamese translations.

## Design

### Pure intent and query layer

Add `lib/expense-intent.ts` (and `lib/expense-intent.test.ts`) to classify expense-related utterances and answer supported questions from an `ExpensesState` without side effects. Intent recognition must use the existing parser/model as the authority that a recordable amount exists; expense language without an amount must not become an expense proposal and must retain the existing task-add behavior. Questions take precedence over recording and task-add intent.

The query layer returns a typed local answer or `null` for unsupported/non-expense questions. It supports at minimum:

- Total spending for the current month.
- Total spending for a named category in the current month.
- Total spending for today.

Use local calendar dates and exact integer amounts from `money.ts`; do not use floating point for money or send expense data outside the device. Format the answer in the app’s selected currency and locale at the assistant boundary.

### Proposal and persistence boundary

Add `components/assistant/use-assistant-expense.ts` as a separate hook rather than overloading `useAssistantAdd`. It owns one pending expense proposal, a bounded expiration lifetime matching the existing 90-second task proposal, explicit accept/decline/cancel behavior, and the write call. It consumes the expense parser, current currency, current expense state, and the expense store mutation interface. The persistence/context integration required to expose those values is part of this phase only to the extent necessary for the assistant; follow the established `createJsonStore` pattern and preserve read-lock/write-queue behavior. No UI page is added.

A successful parse creates a proposal that includes amount, currency-formatted display, resolved category label, and local date. `needs-amount`, `wrong-currency`, and `invalid-amount` are clarification/error outcomes, never pending writes. A failed persistence operation is surfaced to the user and does not announce success.

### Assistant routing and voice

Update `AssistantOverlay.tsx` so the same local router handles typed input and recognized voice utterances. Routing order:

1. Existing local period-tracker handling remains first and unchanged.
2. Existing pending proposal yes/no handling remains in force; expense confirmation is explicit and belongs only to its own pending proposal.
3. Expense questions are answered locally before the AI-ready branch, regardless of whether AI chat is enabled.
4. An expense-recording sentence with a parsed amount creates an expense proposal before ordinary AI forwarding or task-add handling.
5. Unmatched input follows existing AI chat / local task-add behavior unchanged.

Voice uses the existing phone/Soniox capture path. A spoken yes/no can confirm or decline the pending expense using the existing parser. No automatic writes occur from recognition alone. Opening or closing chat, starting another proposal, saying no, expiration, or component teardown must not accidentally leave a stale proposal that can later be confirmed.

Add an “Add an expense” option to the existing assistant question menu. It should start the same existing voice capture path (or guide the user to say/type an amount if no capture is active); it must not create an expense without recognized text and confirmation.

### Errors and privacy

- All expense text, amounts, notes, categories, and query results remain local.
- Expense intents and queries are never sent to the AI provider. Unmatched non-expense questions continue to follow the current AI behavior.
- A no-amount sentence remains eligible for the existing task flow; do not silently reinterpret it as an expense.
- Unknown categories resolve to the existing “Other” behavior.
- Wrong-currency and invalid/ambiguous amounts produce clear localized clarification; no conversion or rounding is attempted.
- Store read failure/read lock or mutation failure prevents writes and produces a user-facing failure, never a false success.

## Acceptance criteria

1. Typing or saying “ăn trưa 45k hôm qua” creates a proposal showing the parsed amount/category/date and writes only after yes.
2. Saying or typing no, cancelling, or allowing the proposal to expire leaves expense state unchanged.
3. “Mua sữa” without a money amount is not stored as an expense and remains eligible for task-add handling.
4. An ambiguous bare VND amount follows the parser’s `needs-amount` result and cannot be confirmed as an expense until clarified.
5. A wrong-currency or invalid-amount parse never produces a writable proposal.
6. “Tháng này tôi đã chi bao nhiêu?” and a category-specific equivalent return local totals, even when AI chat is on; they do not call `chat.send`.
7. A question about expenses is not misclassified as an expense record, even if it mentions a number or category.
8. Voice yes/no controls only the current pending expense proposal; a stale/expired proposal cannot be written.
9. Existing task-add, period-question, general AI chat, wake-word, and one-shot microphone behavior remain unchanged for unrelated utterances.
10. English and Vietnamese strings exist for each new user-visible outcome.

## Testing

- Pure tests for intent precedence, no-amount non-recording, questions versus records, supported month/today/category totals, empty state, custom/unknown categories, and exact currency formatting inputs.
- Hook/store tests for accept, decline, cancel, timeout, read-locked store, failed write, and no duplicate/stale confirmation.
- Run focused tests, the full mobile Bun test suite, and mobile typecheck. UI and microphone behavior require manual verification because this codebase has no component/E2E tests for these flows.

## Implementation boundaries

Expected files:

- Create `packages/mobile/lib/expense-intent.ts` and its test.
- Create the minimum expense store/context module and tests needed by the assistant, using `createJsonStore`; avoid implementing a page.
- Create `packages/mobile/components/assistant/use-assistant-expense.ts` and hook/store tests as feasible under existing test architecture.
- Modify `packages/mobile/components/assistant/AssistantOverlay.tsx` for routing, pending proposal presentation, question-menu entry, and typed/voice confirmation.
- Modify `packages/mobile/lib/i18n/assistant.ts` and any required locale registration to include every new English key and Vietnamese translation.

The implementation plan must identify the exact persistence API and pure query function signatures before coding. No dependency or native-module changes are expected.
