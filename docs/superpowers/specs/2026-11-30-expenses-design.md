# Expense management — design

Status: direction "A" approved (on-device understanding first, AI as an optional extra). Phase 1 is built from this document; phases 2–4 appear only as far as they constrain phase 1.

## Intent

Dayform users plan their time. This adds the same kind of calm, local-first record for money: write down what you spent in one sentence, see where it went. The assistant (Leo) is the quickest way to record a spend, as it already is for tasks.

## Goals

- Record an expense by typing or saying one sentence ("ăn trưa 45k hôm qua", "taxi 120.000đ #đi-lại"). Leo reads it back and writes it only after the user agrees.
- A page that shows the month: total, per category, and the list of expenses; add, edit and delete by hand.
- Everything stays on the device. Understanding the sentence needs no AI and sends nothing anywhere.
- Money is exact: whole numbers in the smallest unit, never floating point.

## Non-goals

Bank sync, receipts/photos, exchange rates, several currencies at once, income and transfers, shared budgets, recurring bills (phase 2), charts beyond a per-category bar.

## Anti-goals

- Never lose or corrupt expense data because of a slow, failed or damaged read (the invariant of the task store).
- Never send amounts or notes to an AI provider unless the user turned on a dedicated switch (phase 3).
- No fifth tab: the tab bar is full.

## Constraints from the codebase

- Small persisted state uses `createJsonStore` (`lib/json-store.ts`) with a parse function, a context with a no-provider fallback and its own key. Goals and Plans are the templates.
- Root routes beside `(tabs)` exist (`app/cycle.tsx`); the Personal menu is `lib/settings-menu.ts`.
- UI strings are English keys with Vietnamese in `lib/i18n/<feature>.ts`; user-written text is never translated; no hex colours in screens.
- `lib/ai-tools.ts` contains NUL bytes and cannot be edited with the usual tools: phase 3 puts expense tools in a new file.
- Dates are local `YYYY-MM-DD`; never UTC or `toISOString()` for a date.
- Tests cover framework-free modules in `lib/`; screens are verified by hand.

## Approaches considered

1. **A — on-device parser first, AI later (chosen).** Works with the AI off and by voice; no amount leaves the phone. Costs a parser that must stay correct.
2. B — AI only. Less code, but useless with the AI off, one provider call per spend, every amount leaves the phone.
3. C — an amount field on tasks. Cheapest, but mixes two ledgers: totals, backup and undo would depend on task rules (archive, repeat).

## Data model

Key `dayform.expenses.v1`, damaged copies under `dayform.expenses.corrupt.`. State `{ items: Expense[], categories: ExpenseCategory[] }`.

```
Expense         { id: "e_xxxxxxxx", amount: int > 0, date: "YYYY-MM-DD", category: string, note: string, createdAt: ISO }
ExpenseCategory { id: string, name: string }   // custom ids are "x_xxxxxxxx"
```

- `amount` is in the smallest unit of the currency: whole dong for VND, cents for USD/EUR (`minorUnits`: 0 or 2).
- Built-in category ids never change: `food`, `transport`, `home`, `shopping`, `health`, `fun`, `other`. Their names are translated; custom names are user content, never translated. An unknown id shows as "Other".
- Limits: 20,000 expenses, amount up to 999,999,999,999, note 200 characters, 20 custom categories. A stored list over a limit is treated as invalid (kept aside, writes locked), never cut silently.
- Currency: `settings.expenses.currency` (`VND | USD | EUR`; default `VND` when the app is Vietnamese, else `USD`). Changing it never converts amounts, only how they are shown; the page says so.

## Reading a sentence (`lib/expense-parse.ts`, pure)

Input: text, `now`, the category list. Output: an expense draft, `needsAmount`, or null. Reuses the date reading and text folding of `quick-add.ts` (today, yesterday, weekdays, `15/11`, accents, `đ`).

- `45k`, `45 nghìn`, `45 ngàn` → 45,000. `1,5 triệu`, `1.5tr`, `1tr5` → 1,500,000. `2 tỷ` → 2,000,000,000.
- `32.000đ`, `32,000 VND`, `32000` → 32,000. A dot or comma followed by exactly three digits is a thousands separator; followed by one or two digits it is a decimal ("1,5 triệu", "$12.50").
- `$12`, `12 usd`, `€9` are read in the currency written. If it differs from the settings currency the draft is refused with a reason; there is no silent conversion.
- A bare number without a unit and under 1,000 in VND is ambiguous ("ăn trưa 45"): the result is `needsAmount` and Leo asks, instead of guessing a 1000× mistake. In USD/EUR it is taken as written.
- A date or time is never read as an amount (`15/11`, `3pm`, `9h`).
- With several amounts, the one with a money unit wins; with none, the last number.
- Category: `#tag` (id or name), else a keyword table (`ăn`, `cơm`, `phở`, `cà phê` → food; `xăng`, `grab`, `taxi` → transport; …), else Other. The table is data, Vietnamese and English, tested.
- Date defaults to today. A future date is accepted and flagged.
- Note: what remains after the recognised words are cut out, trimmed, at most 200 characters.

## Talking to Leo (phase 1, no AI)

`lib/expense-intent.ts` (pure) decides whether a sentence is a spend: a spend verb ("chi", "tiêu", "mua", "trả", "hết", "spent", "paid", "bought") or a parsed amount plus category word, and not a question. A sentence is an expense **only when it holds a money amount**; "mua sữa" with no amount stays a task. A spend shows the same proposal bubble as "add a task": Leo reads "Ăn trưa. Ăn uống, 45.000₫, hôm nay. Ghi nhé?", the user taps Agree or says yes, and the write is one action with its own undo (expenses are not tasks, so the task undo does not apply). A question ("tháng này tôi tiêu bao nhiêu cho ăn uống?") is answered from the stored data on the device.

## Page

Route `app/expenses.tsx` (a root route like `/cycle`), opened from a new Personal row "Expenses" and from Leo's question popup ("Add an expense"). It shows: month header with previous/next, the total, a per-category bar list, the list grouped by day, a quick-add field (same parser, same confirmation), and an add/edit sheet (amount, date, category, note, delete). The empty state shows two example sentences.

## Phases

1. **Phase 1 (this build).** Store, currency formatting, parser, intent, page (view, add, edit, delete), Leo adds by text and voice with confirmation, on-device answers for "how much". Pure logic tested; screens by hand.
2. Budgets per category and month, a progress bar, recurring expenses.
3. AI tools in `lib/ai-expense-tools.ts` (`add_expense`, `edit_expense`, `delete_expense`, `set_budget`; reads `list_expenses`, `expense_summary`). Changes behind confirmation cards, appended after the existing tools so provider caches still hit. Reads give amounts to the model only with the new switch `ai.shareExpenses` (default off).
4. Backup, recovery copies and snapshots carry expenses as an optional field (like categories), with import limits and a compatibility test.

## Risks and calls made (change any of them)

- Phase 1 is not in backups, so uninstalling loses the expenses (as goals and plans today). The page says so until phase 4. The phone's encrypted Auto Backup still applies where it is on.
- One currency and no conversion: the simplest thing that cannot mislead.
- The unitless-amount question costs one reply and prevents a 1000× error.
- Built-in category ids are fixed from day one, so data written now never needs a migration.

## Left to the builder

The keyword table, bar colours (theme tokens), the order of Personal menu rows, the Vietnamese copy, the shape of the parser test table.
