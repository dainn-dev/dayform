# Dayform Expense Tracker Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand Dayform's existing local expense ledger into a reliable single-user, local-first money tracker with backups, income, accounts, transfers, budgets, reports, search, and CSV export.

**Architecture:** Keep one on-device finance store and exact integer minor-unit amounts. Evolve the existing `dayform.expenses.v1` data through a tested parser migration instead of introducing authentication, a backend, or a second ledger; derive balances and reports from immutable transactions rather than persisting computed totals. Ship the work as four independently testable releases so a schema mistake or misleading balance cannot contaminate later features.

**Tech Stack:** Expo SDK 57, React Native, TypeScript, Zod, AsyncStorage, `createJsonStore`, Bun tests, Expo Router, existing Dayform design/i18n system.

**Specs:** `D:\Downloads\expense_tracker_feature_spec.md`; `docs/superpowers/specs/2026-11-30-expenses-design.md`

## Product-fit decisions

### Keep and adapt

- Transactions: expense, income, and transfer; exact integer money; edit/delete; local dates.
- Accounts: cash, bank, e-wallet, savings, other; archive rather than delete after use.
- Categories: separate income and expense scopes; retain immutable built-in IDs and custom names.
- Monthly category budgets with 80% and 100% threshold states.
- Dashboard/reporting: income, expense, cash flow, account balances, category totals, trends.
- Search/filter/sort and CSV export.
- Leo's existing on-device expense entry and local questions, always with explicit confirmation for writes.

### Reject because they conflict with Dayform

- Authentication, profile accounts, password reset, user-ID isolation, server endpoints, database indexes, and server pagination. Dayform is a single-user device-local app.
- A fifth tab. Finance remains a root page opened from Personal and Leo.
- Persisted `currentBalance` or report totals. They must always be derived from opening balances and transactions.
- Binary floating point for money.

### Defer

- Multi-currency conversion, credit-card liability semantics, fees on transfers, subcategories, tags, attachments, recurring transactions, bank sync, OCR, investments, shared wallets, AI financial advice, anomaly detection, and push budget alerts.
- AI-provider tools for income/transfers/budgets until manual flows and the disclosure model are approved. Existing local expense understanding remains enabled.

## Global Constraints

- All financial data remains on-device and must never be added to AI prompts or network requests by default.
- Keep one configured ledger currency (`VND | USD | EUR`); changing it changes formatting only and never converts stored values.
- Store money as non-negative safe integers in minor units; maximum `999_999_999_999`; never calculate money through decimal floating point.
- Use local `YYYY-MM-DD` dates; never `toISOString()` for transaction dates.
- Every write must wait for initial load and run inside the store's serial queue; failed/corrupt reads lock writes.
- Transfers are one atomic transaction record with distinct source/destination accounts and never count as income or expense.
- Historical transactions keep archived account/category references; unknown references render as an explicit fallback rather than being discarded.
- New English UI keys require Vietnamese translations; user-entered names/notes are never translated.
- No new dependency or native module is needed.
- Keep source files focused below the 800-line soft ceiling; split the current screen into feature components before adding accounts and reports.
- Each release that becomes a new APK must bump `expo.version` patch and `android.versionCode` by one immediately before building, not during feature development.

## Review Focus

- Legacy `ExpensesState` with no accounts migrates without losing expenses or inventing a misleading account balance; migrated rows remain reportable but are marked unassigned.
- Editing/deleting a transfer changes both account balances exactly once while total net worth remains unchanged.
- Archived accounts/categories remain readable in history but cannot be selected for new transactions.
- Empty periods, zero budget limits, and over-budget amounts produce finite, explicit results rather than `NaN`, errors, or clipped negative values.
- CSV escaping handles commas, quotes, CR/LF, Vietnamese text, and spreadsheet-formula prefixes without producing an unsafe or malformed export.

---

## Release sequence

1. **Release A — durability first:** include expenses in backup/import/recovery/snapshots before changing the schema.
2. **Release B — ledger foundation:** migrate to typed transactions, accounts, income, and transfers; preserve existing expense and Leo flows.
3. **Release C — control:** monthly budgets, search/filter/sort, and a scalable transaction list.
4. **Release D — insight and portability:** overview/reports, CSV export, and expanded local Leo questions.

Do not combine Releases A and B. A restorable pre-migration copy is the rollback boundary for the largest data-model change.

---

### Task 1: Back up the current expense ledger (Release A)

**Files:**
- Modify: `packages/mobile/lib/backup.ts`
- Modify: `packages/mobile/lib/backup-flow.ts`
- Modify: `packages/mobile/lib/recovery.ts`
- Modify: `packages/mobile/lib/snapshots.ts`
- Modify: the settings backup/recovery components that construct their import/export targets
- Test: `packages/mobile/lib/backup.test.ts`
- Test: `packages/mobile/lib/backup-flow.test.ts`
- Test: `packages/mobile/lib/recovery.test.ts`
- Test: `packages/mobile/lib/snapshots.test.ts`

**Interfaces:**
- Consumes: `ExpensesState`, `parseExpensesText(text): ParsedExpenses`, and `ExpensesContextValue`.
- Produces: optional `expenses?: ExpensesState` in backup payloads and import/recovery targets; legacy backups without it remain valid.

- [ ] Write failing tests proving: expenses round-trip exactly; a task-only old backup still imports; an expense-only file is valid; malformed/over-limit expenses reject without altering current expense state; replace and merge behavior is deterministic; snapshots include expenses only when non-empty.
- [ ] Run `cd packages/mobile && bun test lib/backup.test.ts lib/backup-flow.test.ts lib/recovery.test.ts lib/snapshots.test.ts`; expect RED because backup shapes do not carry expenses.
- [ ] Extend backup parsing and serialization with optional expenses alongside categories/special days/cycle. Reuse the expense parser and limits; never silently trim records. Merge by expense/custom-category ID, retaining current rows when IDs conflict; replace swaps the whole validated state.
- [ ] Wire import, recovery, and snapshots through `useExpenses()`. A failed expense import reports `expenses: "failed"` without claiming full success.
- [ ] Run focused tests, then `cd packages/mobile && bun test && bun run typecheck`; expect all pass.
- [ ] Review with `ecc:code-reviewer` and `ecc:security-reviewer`; commit `feat: include expenses in local backups`.

### Task 2: Introduce the versioned finance model and lossless migration (Release B)

**Files:**
- Create: `packages/mobile/lib/finance-model.ts`
- Create: `packages/mobile/lib/finance-model.test.ts`
- Create: `packages/mobile/lib/finance-migrate.ts`
- Create: `packages/mobile/lib/finance-migrate.test.ts`
- Modify: `packages/mobile/lib/expenses-store.ts`
- Modify: `packages/mobile/lib/expenses.ts` (retain compatibility exports temporarily)
- Modify: Task 1 backup parsers to accept both legacy and current shapes

**Interfaces:**
- Produces `TransactionType = "expense" | "income" | "transfer"`.
- Produces `FinanceTransaction = { id; type; amount; date; categoryId: string | null; accountId: string | null; sourceAccountId: string | null; destinationAccountId: string | null; note; merchant; createdAt; updatedAt }`.
- Produces `FinanceAccount = { id; name; type: "cash" | "bank" | "wallet" | "savings" | "other"; openingBalance; archived; createdAt; updatedAt }`.
- Produces `FinanceCategory = { id; scope: "expense" | "income"; name: string | null; archived; custom }`.
- Produces `FinanceStateV2 = { version: 2; transactions; accounts; categories; budgets: [] }` and `parseFinanceText(text): { state; valid; lossy; migrated }`.
- Migration: each legacy expense becomes an expense transaction with identical ID/amount/date/category/note/createdAt, `accountId: null`, empty merchant, and equal `updatedAt`. It counts in spending reports but not account balances.

- [ ] Write migration tests pinning all legacy fields, custom/unknown categories, corrupt input, duplicate IDs, limits, idempotence, and the absence of any synthetic balance/account.
- [ ] Run `cd packages/mobile && bun test lib/finance-model.test.ts lib/finance-migrate.test.ts`; expect RED.
- [ ] Implement discriminated schemas and `parseFinanceText`. Expense/income require a category; new rows require an account, but migrated rows may keep `accountId: null`; transfers require distinct source/destination IDs and null category/account.
- [x] **Ruling (Task 2 review):** store v2 under a NEW key `dayform.finance.v2` (corrupt prefix `dayform.finance.corrupt.`), read `dayform.expenses.v1` only as the migration source while the v2 key is absent, and never rewrite or delete the v1 key. Reason: a build that meets v2 data under the v1 key reads it as invalid, copies it aside, shows an empty ledger (the store is not locked once the copy succeeds) and overwrites the key on its next write. Loading alone never writes; the first successful mutation writes v2.
- [x] **Task 3 done (ledger, store, context):** `finance-ledger.ts` (pure ops, derived balances; a total outside the safe-integer range is `null`), `finance-store.ts` (key `dayform.finance.v2`, v1 read only when v2 is absent, v1 never written), `finance-context.tsx` (`FinanceProvider` / `useFinance`, mounted inside `ExpensesProvider`). `useExpenses()` and the v1 store are untouched.
- [ ] **Ruling (Task 3) — must be closed at the START of Task 4, before any screen writes v2:** (1) the backup `finance` payload (item a below) was NOT done in Task 3, because nothing writes v2 yet; the moment a screen calls `useFinance().add*`, backups, recovery copies and snapshots would carry only the old v1-shaped `expenses` and silently drop accounts, income and transfers. (2) The expenses screen and Leo still write v1 through `useExpenses()`, while `useFinance()` has loaded a separate in-memory copy: Task 4 must move both onto `useFinance()` in the same change (the legacy adapter maps `Expense` to `FinanceTransaction` with `allowUnassigned`), or the two ledgers drift. Cost if wrong: data loss on restore, or an expense shown in one place and not the other.
- [ ] **Carry into Task 3 (now the start of Task 4):** (a) Release A backups, recovery copies and snapshots carry the v1-shaped `expenses` field, which cannot hold accounts, income or transfers: Task 3 must add a v2 `finance` payload to `serializeBackup` / `parseBackup` / `runImport` / `takeSnapshot` and keep reading the legacy `expenses` field, or backups silently lose data. (b) A balance can pass `Number.MAX_SAFE_INTEGER` (20,000 rows x 999,999,999,999), so `accountBalance` must refuse or flag a total outside the safe range instead of returning an inexact number.
- [ ] Run current expense/parser/assistant/store tests plus migration tests; expect existing behavior green through compatibility adapters.
- [ ] Review with `ecc:code-reviewer`, `ecc:typescript-reviewer`, and `ecc:security-reviewer`; commit `refactor: migrate expenses to a finance ledger`.

### Task 3: Add immutable account and transaction operations (Release B)

**Files:**
- Create: `packages/mobile/lib/finance-ledger.ts`
- Create: `packages/mobile/lib/finance-ledger.test.ts`
- Modify: `packages/mobile/lib/expenses-context.tsx` (preserve `useExpenses()` during migration)

**Interfaces:**
- Produces `addAccount`, `updateAccount`, `archiveAccount`, `addTransaction`, `updateTransaction`, `removeTransaction`.
- Produces `accountBalance(state, accountId): number`, `accountBalances(state)`, and `transactionEffect(transaction, accountId): number`.
- Opening balance must be `>= 0`; negative liability semantics remain deferred.

- [ ] Write failing tests for income increase, expense decrease, transfer debit/credit, net-worth neutrality, edit across accounts/types, delete reversal, same-account rejection, archived-account rejection for new rows, historical visibility, overflow, duplicate IDs, and null legacy account exclusion.
- [ ] Run `cd packages/mobile && bun test lib/finance-ledger.test.ts`; expect RED.
- [ ] Implement pure immutable operations and derived balances; validate the complete candidate before replacing an existing row; never persist current balances.
- [ ] Expose operations through one `store.apply(...)` each. A transfer is one record and therefore one atomic write.
- [ ] Run store, migration, ledger, and assistant tests.
- [ ] Review and commit `feat: add local accounts income and transfers`.

### Task 4: Split and extend the finance screen (Release B)

**Progress note (2026-12-01):** Backup/recovery/snapshot now serialize the full v2 state under `finance`, while accepting the Release A v1 `expenses` field by migrating it in memory. `FinanceProvider` is the only root-mounted ledger; the old v1 provider is no longer mounted. The expense editor/Leo were moved to v2 through `finance-expense-adapter`, preserving expense behavior. The screen now has Overview/Transactions/Accounts segments, expense/income/transfer editor, account CRUD/archive, and transaction edit/delete. Task 4 remains open for the planned manual cross-style/accessibility pass and independent review; reports, budgets and filters stay in Tasks 5–7.

**Ruling (Task 4):** while the account picker is used for a manual expense/income, new rows require a selected active account; Leo and the existing quick-add keep an unassigned row when there is no single active account to infer. Reason: never guess which wallet receives a real-world expense. Cost if wrong: legacy/quick-added rows are omitted from account balances until the user assigns them (the overview flags unassigned historical rows).

**Files:**
- Refactor: `packages/mobile/components/expenses/ExpensesContent.tsx`
- Create: `packages/mobile/components/expenses/FinanceOverview.tsx`
- Create: `packages/mobile/components/expenses/TransactionList.tsx`
- Create: `packages/mobile/components/expenses/TransactionEditor.tsx`
- Create: `packages/mobile/components/expenses/AccountsSection.tsx`
- Create: `packages/mobile/components/expenses/AccountEditor.tsx`
- Create/Test: `packages/mobile/lib/finance-view.ts`, `finance-view.test.ts`
- Modify: `packages/mobile/lib/i18n/expenses.ts`

**Interfaces:**
- Consumes Task 3 operations/balances.
- Produces manual CRUD for all transaction types and create/edit/archive account flows.

- [ ] Write failing view-model tests for transaction labels/signs, active account/category options, archived historical labels, unassigned legacy warning, month summaries, transfer exclusion, and empty states.
- [ ] Split the current screen without changing its expense/quick-add behavior.
- [ ] Add Overview, Transactions, and Accounts as a compact in-page segmented control—not app-shell tabs.
- [ ] Add a unified editor: expense/income show account + scoped category; transfer shows source + destination. Confirm delete and surface locked/save errors.
- [ ] Preserve Leo's current flow; after accounts exist, choose the user's explicit active account, never guess among multiple accounts. Legacy unassigned rows remain editable.
- [ ] Add Vietnamese strings and TalkBack labels; manually verify all transaction/account flows, legacy rows, both languages, themes, and four styles.
- [ ] Run full mobile tests/typecheck; review with code, React, and accessibility agents; commit `feat: add finance accounts and transactions UI`.

### Task 5: Add monthly category budgets (Release C)

**Progress note (2026-12-01):** Added `FinanceBudget` to the v2 state and parser (`id`, category, `YYYY-MM`, integer limit, fixed 80/100 thresholds, acknowledged levels and timestamps); pure `setBudget`/`budgetStatus`/acknowledge/remove operations; finance context actions; monthly Budgets section on the Finance page with progress, over/remaining and dismissible in-app threshold notices. No rollover or push notification. Task 5 tests cover matching month/category, income/transfer exclusion, zero/overspend, archived history and persistence validation.

**Ruling (Task 5):** derive threshold crossings from current utilization and store only acknowledged threshold levels; changing the budget limit resets acknowledgements. Reason: avoids repeated alerts and permits re-notice if spending later crosses again after being edited back below. Cost if wrong: an amount edit can notify again even within the same month.


**Files:**
- Create/Test: `packages/mobile/lib/finance-budget.ts`, `finance-budget.test.ts`
- Create: `packages/mobile/components/expenses/BudgetsSection.tsx`
- Create: `packages/mobile/components/expenses/BudgetEditor.tsx`
- Modify: `packages/mobile/lib/finance-model.ts`
- Modify: `packages/mobile/lib/i18n/expenses.ts`

**Interfaces:**
- Produces `FinanceBudget = { id; categoryId; month: "YYYY-MM"; limit; thresholds: [80, 100]; acknowledged: number[]; createdAt; updatedAt }`.
- Produces `budgetStatus(state, budget): { spent; remaining; utilization; crossed }`.

- [ ] Write failing tests for expense-only sums, month/category boundaries, income/transfer exclusion, zero-limit safety, overspend, edit/delete, archived history, and crossing 80/100 only once.
- [ ] Implement one budget per expense category/month; no rollover or push notification.
- [ ] Add list/editor showing spent, remaining/over, utilization, and in-app threshold state.
- [ ] Run focused/full tests and typecheck; review and commit `feat: add monthly spending budgets`.

### Task 6: Add scalable search, filtering, and sorting (Release C)

**Progress note (2026-12-01):** Added `finance-query.ts` with accent-insensitive note/merchant search reusing `normalizeText`, inclusive dates, type/account/category filters, transfer matching on either account, deterministic sorts. TransactionList is a virtualized FlatList with grouped day labels; filters are stateful and clearable. Task 6 currently verified by 5 focused query tests plus the full suite and typecheck. No server pagination was added.

**Files:**
- Create/Test: `packages/mobile/lib/finance-query.ts`, `finance-query.test.ts`
- Create: `packages/mobile/components/expenses/TransactionFilters.tsx`
- Modify: `packages/mobile/components/expenses/TransactionList.tsx`

**Interfaces:**
- Produces `queryTransactions(transactions, query)` with text, inclusive date range, type, account, category, and sort (`date-newest | date-oldest | amount-high | amount-low`).

- [ ] Write failing tests for accent-insensitive merchant/note search including `đ`, combined filters, either side of a transfer, archived references, stable ties, clear-all, and empty results.
- [ ] Reuse Dayform's accent folding and implement the pure query pipeline.
- [ ] Replace all-row `ScrollView` rendering with `FlatList`; retain grouped dates and stable ID keys. Do not implement server pagination.
- [ ] Verify, review, and commit `feat: add transaction search and filters`.

### Task 7: Add reports and financial overview (Release D)

**Progress note (2026-12-01):** Added `finance-report.ts` as the shared aggregate source for date presets, income/expense/net, current account balances, expense-category totals/top five, daily trend and recent transactions. FinanceOverview now consumes this report source. Reports section adds this month/last month/last 3 months/this year/custom range presets and themed View-based bars (no chart dependency).

**Ruling (Task 7):** any aggregate that exceeds JavaScript's safe-integer range is `null`/unavailable, including category and daily trend totals, not a rounded or clamped number. Reason: finance values must remain exact. Cost if wrong: a report with thousands of maximum-value transactions shows a dash for the affected aggregate rather than an approximate total.

**Files:**
- Create/Test: `packages/mobile/lib/finance-report.ts`, `finance-report.test.ts`
- Create: `packages/mobile/components/expenses/ReportsSection.tsx`
- Modify: `packages/mobile/components/expenses/FinanceOverview.tsx`

**Interfaces:**
- Produces `financeReport(state, range, filters)` with income, expense, net cash flow, assigned-account balance, category breakdown, trend rows, top categories, and recent transactions.

- [ ] Write failing tests for transfer exclusion from cash flow, custom ranges, month/year/leap boundaries, unassigned legacy expenses, archived references, empty periods, and exact integer totals.
- [ ] Implement one shared aggregation source used by overview, budgets, reports, and local Leo answers.
- [ ] Build this month, last month, last 3 months, this year, and custom presets. Use themed Views; no chart dependency.
- [ ] Verify, review, and commit `feat: add local finance reports`.

### Task 8: Export safe CSV (Release D)

**Progress note (2026-12-01):** Added pure `financeTransactionsToCsv` and a private-cache Expo share adapter. CSV uses CRLF/RFC 4180 escaping, exact dot-decimal text from integer minor units, prefixes formula-leading text fields (including control/whitespace prefixes), labels archived/missing references, and exports the exact currently filtered rows from Transactions with the selected date/filter scope and row count. Stale CSV cache files are removed on next export and app start; no content is logged. Task 8 tests and full suite/typecheck/lint passed.


**Files:**
- Create/Test: `packages/mobile/lib/finance-csv.ts`, `finance-csv.test.ts`
- Create: `packages/mobile/components/expenses/FinanceExportSection.tsx`
- Modify or reuse: existing file/share adapter boundary
- Modify: `packages/mobile/lib/i18n/expenses.ts`

**Interfaces:**
- Produces `transactionsToCsv(state, transactions, locale): string` with `date,type,amount,currency,account,source_account,destination_account,category,merchant,note`.

- [ ] Write failing tests for RFC 4180 quoting, CRLF, Vietnamese, quotes/newlines/commas, exact decimal text, archived labels, empty exports, and formula prefixes (`=`, `+`, `-`, `@`) escaped as text.
- [ ] Generate decimals from integer minor units without floating point. Export the current filter/range and label that scope.
- [ ] Add file/share UI with explicit errors; never log content; clean temporary files on the next start/export.
- [ ] Verify, security-review, and commit `feat: export finance transactions to CSV`.

### Task 9: Expand local Leo finance questions without disclosing data (Release D)

**Files:**
- Modify/Test: `packages/mobile/lib/expense-intent.ts`, `expense-intent.test.ts`
- Modify: `packages/mobile/lib/assistant-expense.ts`
- Modify: `packages/mobile/components/assistant/use-assistant-expense.ts`
- Modify: `packages/mobile/lib/i18n/assistant.ts`

**Interfaces:**
- Consumes `financeReport`.
- Produces local answers for spending, income, cash flow, category totals, budget remaining, and account balances.

- [ ] Write failing tests asserting supported questions resolve before `chat.send`, unsupported questions embed no finance data, transfer/income wording never silently becomes expense, and confirmed expenses require an explicit account.
- [ ] Add only local query intents. Do not add AI tools or finance data to system prompts.
- [ ] Run expense/task-add/period/voice/AI-loop regression tests, then full tests/typecheck.
- [ ] Security-review provider payload isolation; commit `feat: answer finance questions on device`.

### Task 10: Final release verification and documentation

**Progress note (2026-12-01):** Automated release verification passes: 3,866 mobile tests, mobile app/test typecheck, targeted oxlint, and diff whitespace check. Pure finance modules have 92–100% line coverage (overall tested pure modules 99.38%). Whole-branch review found and fixed one HIGH bug (an income transaction could not be edited while retaining its income category) with a regression test, and removed a duplicated Reports render. Security review found no CRITICAL/HIGH issues. Root `bun run lint` remains blocked because runkit cannot find Bun in `%PATH%`; targeted oxlint passes. Manual device acceptance has not been performed. No APK was built, so version metadata was not changed.

**Deferred MEDIUM review findings:** remap budget category IDs during cross-device merge; preserve readable legacy migration when the expanded v2 payload exceeds its cap; make budget aggregation safe-integer-aware; broaden local finance-question detection; report lossy finance backup rows; enforce backup limits by UTF-8 bytes before parsing. These are recorded, not silently treated as release blockers, because Task 10 requires fixing CRITICAL/HIGH findings.

**Files:**
- Modify: `CLAUDE.md` only for durable architecture facts
- Modify: `README.md` / `DOWNLOAD-README-VI.md` only if user-facing backup/setup behavior changed
- Modify: `packages/mobile/app.json` only when producing the APK

- [ ] Run `cd packages/mobile && bun test --coverage`, root `bun run typecheck`, and `bun run lint`; require all green and 80%+ coverage for pure finance modules.
- [ ] Manually test fresh install, legacy migration, corrupt-read lock, backup/replace/merge/restore, each transaction lifecycle, archive, budgets, search, reports, CSV, Leo local questions, and restart persistence.
- [ ] Run whole-branch code, TypeScript, React, and security reviews; fix CRITICAL/HIGH findings and rerun affected checks.
- [ ] Only when building an APK, bump `expo.version` patch and `android.versionCode` exactly once; update generated Gradle fields too if building without prebuild.
- [ ] Commit release metadata separately as `chore: bump version for finance tracker release`.

## Explicitly excluded acceptance items from the generic spec

The following are intentionally not Dayform requirements: registration/sign-in/sign-out/password reset; user-ID isolation; backend authorization; server endpoints/validation; database indexing; server pagination; per-account currencies; credit-card debt semantics. Their underlying safety goals are met through device-local storage, encrypted Android Auto Backup where available, schema validation, serial atomic store writes, and exact derived calculations.
