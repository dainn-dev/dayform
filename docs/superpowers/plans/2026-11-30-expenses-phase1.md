# Expenses phase 1 — implementation plan

Spec: `docs/superpowers/specs/2026-11-30-expenses-design.md`. Work in `packages/mobile`. Every logic step is test-first (`bun test lib/<file>.test.ts`: see it fail, then pass). After each step run `bun run typecheck`. Commit per task group. Version bump (1.2.87 / versionCode 99) only in the last task.

## Task 1 — money (`lib/money.ts`, `lib/money.test.ts`)

Pure. `Currency = "VND" | "USD" | "EUR"`; `minorUnits(c)` (0, 2, 2); `formatMoney(amount, currency, locale)` using integers only (no float division: split with `Math.trunc` and `%`), thousands grouping by locale (`45.000₫` for vi-VN, `$45.00` for en-US), `parseAmountText` is NOT here (Task 3).
Tests: 0 and large values (999,999,999,999), USD cents (`1250` → `$12.50`), VND grouping, no `-0`, rejects non-integers.

## Task 2 — store (`lib/expenses.ts`, `lib/expenses.test.ts`)

Pure model, patterned on `lib/goals.ts`. Types from the spec. `parseExpensesText` (Zod; over-limit or invalid list → `valid:false`, never truncated; individual bad records dropped → `lossy:true`), `addExpense`, `updateExpense`, `removeExpense`, `addExpenseCategory`, `renameExpenseCategory`, `removeExpenseCategory` (moves its expenses to `other` first, in one state change), `generateExpenseId` (`e_` + 8), `BUILTIN_EXPENSE_CATEGORIES`, `resolveExpenseCategory` (unknown → other), `monthRange`, `monthTotal`, `totalsByCategory`, `groupByDay` (newest first, stable).
Tests: id/amount/date validation, limits (20,000 expenses; 20 custom categories; note 200), idempotent add of the same id, delete category moves items, totals use integers only, month boundaries (31 Dec → 1 Jan, leap day), unknown category shows as other.

## Task 3 — sentence parser (`lib/expense-parse.ts`, `lib/expense-parse.test.ts`)

Table-driven tests first (copy every example of the spec's "Reading a sentence" section as a row, plus: `1tr5`, `2 tỷ`, `$12.50` in VND settings → refused, `ăn trưa 45` → `needsAmount`, `15/11` not an amount, `3pm` not an amount, two amounts, `#đi-lại`, "hôm qua", future date flagged, note cut to 200, accents missing "an trua 45k"). Then implement: fold text with `normalizeText` from `lib/search.ts`; amount scanner on the folded text (separator rule: dot/comma + exactly 3 digits = thousands, 1–2 = decimal; units k/nghin/ngan/tr/trieu/ty/đ/vnd/usd/$/€); reuse `parseQuickAdd(text, { now, categories })` for the date by feeding it the text with the amount span blanked out (so `15/11` stays a date and the amount is never taken twice); keyword table in `lib/expense-keywords.ts` (data only, tested for duplicates across categories).
Output type: `{ kind: "draft"; amount; date; category; note; future: boolean } | { kind: "needs-amount"; draft-without-amount } | { kind: "wrong-currency"; found: Currency } | null`.

## Task 4 — intent and answers (`lib/expense-intent.ts`, `lib/expense-answers.ts`, tests)

`readExpenseRequest(transcript, ctx)` → `"add" | "ask" | "none"` plus the draft: add only if a money amount parsed (a bare "mua sữa" is `none`, so the task path keeps it), not question-like (reuse the question openers of `assistant-add.ts`: export `QUESTION_START` or a small `isQuestionLike`). `answerExpenseQuestion(text, expenses, now, locale…)` handles "bao nhiêu / how much" with optional category and "tháng này / tháng trước / hôm nay / tuần này", returning a `Line`-style `{ text, vars }` where user-written notes are values, never translated. `describeExpense(draft, ctx)` for the spoken proposal ("Ăn trưa. Ăn uống, 45.000₫, hôm nay. Ghi nhé?").
Tests: verbs in both languages, "tháng này tôi tiêu bao nhiêu cho ăn uống" → ask with category food and current month, sentences with an amount and a task word still pick the right path (decision table in the test), empty data answer.

## Task 5 — settings (`lib/settings.ts`, `lib/settings.test.ts`)

Add `expenses: { currency }` group with `.catch` defaults (`VND`); extend the existing defaults test. Do not add to `OPEN_SETTINGS` in `ai-tools.ts` (phase 3 decides). The default for a Vietnamese app is `VND`: the schema default is `VND`; the page lets the user change it.

## Task 6 — context + root provider (`lib/expenses-context.tsx`, `app/_layout.tsx`)

Copy `goals-context.tsx` (key `dayform.expenses.v1`, corrupt prefix `dayform.expenses.corrupt.`), actions `add / update / remove / addCategory / renameCategory / removeCategory`, and an `undo` slot of one step (`lastRemoved` / `lastAdded`) used by the page. Insert `ExpensesProvider` next to `PlansProvider`. No unit test (glue), covered by the store tests in Task 2.

## Task 7 — page (`app/expenses.tsx`, `components/expenses/*`)

`ExpensesContent` (month header, total, per-category bars as plain Views from theme tokens, day-grouped list), `ExpenseSheet` (amount text field using `parseAmountText`, date, category chips, note, delete with confirm), `ExpenseQuickAdd` (text field → parser → confirmation row with Agree/Edit/Cancel; `needs-amount` asks for the amount in place). Use `useTheme`/`useThemedStyles`, `Button`, `Chip`, `IconButton`, `Surface`; `useBackToPersonal()` like `/cycle`. A visible line: "Not included in backups yet." Empty state with two example sentences. Strings in `lib/i18n/expenses.ts`, registered in `lib/i18n/index.ts`; user text (notes, custom category names) never translated.

## Task 8 — entry points

`lib/settings-menu.ts`: row `expenses` (group "tasks", icon `wallet-outline`) that routes to `/expenses` (like the Cycle row: extend `rowHref`, keep the `Record<PageSlug,…>` rule — the page is a route, so add a `MenuHref` case and a menu test). Leo's popup: a button "Add an expense" opening `/expenses` with the quick-add field focused.

## Task 9 — Leo adds by talking (`components/assistant/use-assistant-expense.ts`, small edits in `AssistantOverlay.tsx`)

Mirror `use-assistant-add.ts`: after the preset-question and task checks fail to claim a sentence, run `readExpenseRequest`; for `add` hold a proposal bubble (Agree/No, spoken yes/no through `parseYesNo`, expires after 90 s), write through `useExpenses().add`, offer undo in the bubble; for `ask` answer locally with `answerExpenseQuestion`; for `needs-amount` ask "How much?" and use the next sentence as the amount. With the AI chat on, the typed/spoken sentence still goes to the chat (phase 3 gives the AI the tools); the on-device path runs only when the chat is off, exactly as task adding does. Order matters and is tested in `lib/expense-intent.test.ts`: period question → preset question → task add (explicit verb, no amount) → expense (amount present).

## Task 10 — verify and ship

`bun test` (all), `bun run typecheck`, `git diff --check`. Build the preview APK as `com.dayform.hpxhrm5k.preview` and check by hand on the phone: add by typing, add by saying, the 45 question, edit, delete, month change, currency change, empty state, Vietnamese strings, dark mode. Then bump `expo.version` to 1.2.87 / `versionCode` 99, PR, wait for CI, merge, tag `v1.2.87`.

## Risks to watch while building

- The amount scanner and `parseQuickAdd` must not both consume `15/11` or `3pm`; Task 3's blanking step has a dedicated test.
- `needs-amount` must never write anything; only a confirmed draft reaches the store.
- The page and Leo must not both open a confirmation for one sentence; the quick-add field and the overlay are separate entry points and only one is ever active.
- Never `Edit` `lib/ai-tools.ts` (NUL bytes); phase 1 does not touch it.
