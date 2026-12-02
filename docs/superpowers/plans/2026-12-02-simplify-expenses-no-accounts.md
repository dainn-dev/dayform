# Simplify Expenses Without Accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove accounts and transfers from the Expenses experience while keeping existing finance v2 account/transfer data stored and restorable.

**Architecture:** Keep `FinanceStateV2` and backup/recovery unchanged. Add a pure visible-ledger boundary that hides transfers and ignores accounts, then make every UI/report/CSV/Leo consumer use it. New transactions are only expense/income with `accountId: null`.

**Tech Stack:** TypeScript, React Native/Expo, Bun test, existing finance modules.

**Spec:** `docs/superpowers/specs/2026-12-01-simplify-expenses-no-accounts-design.md`

**Progress (2026-12-02):** All five tasks were implemented test-first. Accounts and transfers are hidden from Expenses UI, queries, reports, CSV and Leo; stored accounts, account references and transfers are preserved by store and backup round-trip tests. New expense/income rows use `accountId: null`. Ruling: ledger account APIs and account/transfer schema fields remain internal for compatibility, but are not exposed through `useFinance()` or any product screen.

## Global Constraints

- Do not delete, rewrite, migrate, or drop stored `accounts`, transfer rows, or account references.
- Existing backups containing accounts and transfers remain importable; round trips remain lossless.
- Transfers never affect income, expense, net cash flow, budgets, or category totals.
- No account, source-account, destination-account, balance, or transfer control/wording remains in Expenses UI or exported CSV.
- Do not change the version, create a release, or publish an APK during this plan.

## Review Focus

- A legacy transfer is stored but never visible in list, search, filters, report recents, CSV, or Leo. Test: visible-ledger and report tests.
- A legacy expense/income with an account reference remains counted and displays without account text. Test: view, query, CSV tests.
- Editing a legacy expense/income preserves its hidden account reference unless intentionally changed; new rows use `null`. Test: editor-model/ledger tests.
- Backup/restore of a ledger with accounts and transfers remains unchanged. Test: existing backup tests plus a no-account UI regression guard.
- Leo no longer answers account-balance questions and never falls through to AI. Test: intent/routing tests.

---

### Task 1: Visible expense/income ledger boundary

**Files:**
- Create: `packages/mobile/lib/finance-visible.ts`
- Create: `packages/mobile/lib/finance-visible.test.ts`
- Modify: `packages/mobile/lib/finance-view.ts`
- Modify: `packages/mobile/lib/finance-view.test.ts`
- Modify: `packages/mobile/lib/finance-query.ts`
- Modify: `packages/mobile/lib/finance-query.test.ts`
- Modify: `packages/mobile/lib/finance-report.ts`
- Modify: `packages/mobile/lib/finance-report.test.ts`

**Interfaces:**
- Produces: `visibleTransactions(rows: readonly FinanceTransaction[]): FinanceTransaction[]` returning only expense/income rows.
- Produces: `transactionDisplay(row: FinanceTransaction): { sign: -1 | 1 }` for visible rows only.
- Changes: `FinanceTransactionQuery` removes `accountId` and `type` accepts `"expense" | "income" | null`.
- Changes: `ReportFilters` removes `accountId`; `FinanceReport` removes `accounts`.

- [x] **Step 1: Write failing tests** proving transfers are excluded from visible rows, month views, queries, report recent rows and totals; account references on expense/income rows do not affect visibility or amounts; sort/search/date/category behavior is unchanged.
- [x] **Step 2: Run** `cd packages/mobile && bun test lib/finance-visible.test.ts lib/finance-view.test.ts lib/finance-query.test.ts lib/finance-report.test.ts`; expect RED because the visible boundary and removed account filters do not exist.
- [x] **Step 3: Implement `finance-visible.ts` and update view/query/report** to apply the boundary first. Remove account filtering and account balances from public query/report shapes; keep ledger balance code untouched for backward-compatible internals/tests.
- [x] **Step 4: Run** the same focused tests; expect PASS.
- [x] **Step 5: Commit** `refactor: hide transfers and accounts from finance views`.

### Task 2: Remove account/transfer from transaction creation and editing

**Files:**
- Modify: `packages/mobile/components/expenses/TransactionEditor.tsx`
- Create: `packages/mobile/lib/finance-transaction-form.ts`
- Create: `packages/mobile/lib/finance-transaction-form.test.ts`
- Modify: `packages/mobile/lib/finance-context.tsx`
- Modify: `packages/mobile/components/expenses/ExpensesContent.tsx`
- Modify: `packages/mobile/lib/i18n/expenses.ts`

**Interfaces:**
- Produces: `buildTransactionFromForm(input: TransactionFormInput, existing: FinanceTransaction | null, now: string): FinanceTransaction | null`.
- Rule: new rows are `accountId: null`; existing expense/income rows preserve their hidden `accountId`; transfer rows cannot be created and are not editable through this form.
- Changes: provider no longer exposes account actions or account balances to screens, but the stored state/import/export remain unchanged.

- [x] **Step 1: Write failing form tests** for new expense, new income, editing preserving hidden accountId, invalid amount, income/expense category selection, and rejecting transfer construction.
- [x] **Step 2: Run** `cd packages/mobile && bun test lib/finance-transaction-form.test.ts`; expect RED because the helper is missing.
- [x] **Step 3: Implement the form helper** and update `TransactionEditor` to show only Expense and Income, remove all account pickers/error wording, and save through the helper. Update quick expense save to always use `accountId: null` and no `allowUnassigned` account inference.
- [x] **Step 4: Remove account actions/balances from `FinanceContextValue`** and update the context fallback; keep imports/exports and store state intact.
- [x] **Step 5: Run** focused form/context tests, typecheck, and targeted lint; expect PASS.
- [x] **Step 6: Commit** `feat: record expenses and income without accounts`.

### Task 3: Remove Accounts section and account/transfer UI

**Files:**
- Modify: `packages/mobile/components/expenses/ExpensesContent.tsx`
- Delete: `packages/mobile/components/expenses/AccountsSection.tsx`
- Modify: `packages/mobile/components/expenses/FinanceOverview.tsx`
- Modify: `packages/mobile/components/expenses/ReportsSection.tsx`
- Modify: `packages/mobile/components/expenses/TransactionFilters.tsx`
- Modify: `packages/mobile/components/expenses/TransactionList.tsx`
- Modify: `packages/mobile/lib/i18n/expenses.ts`
- Create: `packages/mobile/lib/finance-no-accounts-ui.test.ts`

**Interfaces:**
- Produces: Expenses sections exactly `overview | transactions | budgets | reports`.
- Produces: type filter values `all | expense | income`.

- [x] **Step 1: Write failing source-text guard test** that the listed Expenses UI source files contain no `AccountsSection`, `Account balances`, `All accounts`, `Unassigned account`, `Transfer`, `From account`, or `To account` user-facing strings.
- [x] **Step 2: Run** `cd packages/mobile && bun test lib/finance-no-accounts-ui.test.ts`; expect RED.
- [x] **Step 3: Remove the Accounts tab and component**, replace the overview account card with nothing, remove report account balances, remove account/transfer filter controls and list labels. Keep overview income/expense/net and budget/report behavior.
- [x] **Step 4: Remove now-unused account/transfer translation keys** only when no source or test references them.
- [x] **Step 5: Run** guard test, finance UI-adjacent tests, typecheck, and targeted lint; expect PASS.
- [x] **Step 6: Commit** `feat: remove accounts and transfers from expenses ui`.

### Task 4: CSV and Leo without accounts

**Files:**
- Modify: `packages/mobile/lib/finance-csv.ts`
- Modify: `packages/mobile/lib/finance-csv.test.ts`
- Modify: `packages/mobile/components/expenses/FinanceExportButton.tsx`
- Modify: `packages/mobile/lib/finance-intent.ts`
- Modify: `packages/mobile/lib/finance-intent.test.ts`
- Modify: `packages/mobile/lib/finance-routing.test.ts`
- Modify: `packages/mobile/lib/i18n/expenses.ts`

**Interfaces:**
- Changes CSV header to `date,type,amount,currency,category,merchant,note`.
- `financeTransactionsToCsv` exports only visible expense/income rows and no account labels.
- `FINANCE_ANSWER_KEYS` removes account-balance answer wording.

- [x] **Step 1: Write failing tests** for the new CSV header/row shape, hidden transfer exclusion even if passed explicitly, preserved formula escaping/CRLF/amount text, Leo balance-question consumed as unsupported local, and no AI fallback.
- [x] **Step 2: Run** `cd packages/mobile && bun test lib/finance-csv.test.ts lib/finance-intent.test.ts lib/finance-routing.test.ts`; expect RED.
- [x] **Step 3: Implement CSV and Leo changes** without altering transaction/budget answers or privacy boundary tests.
- [x] **Step 4: Run** focused tests plus AI prompt/tool privacy tests; expect PASS.
- [x] **Step 5: Commit** `feat: export and answer expense data without accounts`.

### Task 6: Compact Expenses layout verified on device

**Approved layout update (2026-12-02):** Based on the connected vivo V2352A screenshot at 1260×2800, the four section selectors use one equal-width row; the month switcher is omitted on Reports; Overview metrics are three columns; Transactions uses a search/filter/export toolbar, a modal filter sheet, compact applied-filter summary, and a floating add button. Keep the first transaction visible above the fold where content permits.

**Implementation progress (2026-12-02):** Added `activeFilterCount` / `filterSummary`, equal-width `SectionTabs`, transactional `TransactionFilterSheet`, compact row search/filter/export, and a three-column overview. The Plan 3 source guard covers the compact structure. Device verification remains to be run.

**Files:**
- Create: `packages/mobile/lib/finance-filter-summary.ts`
- Create: `packages/mobile/lib/finance-filter-summary.test.ts`
- Create: `packages/mobile/components/expenses/SectionTabs.tsx`
- Create: `packages/mobile/components/expenses/TransactionFilterSheet.tsx`
- Modify: `packages/mobile/components/expenses/ExpensesContent.tsx`
- Modify: `packages/mobile/components/expenses/FinanceOverview.tsx`
- Modify: `packages/mobile/components/expenses/TransactionFilters.tsx`
- Modify: `packages/mobile/components/expenses/TransactionList.tsx`
- Modify: `packages/mobile/components/expenses/FinanceExportButton.tsx`
- Modify: `packages/mobile/lib/i18n/expenses.ts`
- Modify: `packages/mobile/lib/finance-no-accounts-ui.test.ts`

**Interfaces:**
- Produces: `activeFilterCount(query: FinanceTransactionQuery, month: string): number` — counts text, type, category, custom date range different from the selected month, and non-default sort.
- Produces: `filterSummary(query: FinanceTransactionQuery, month: string): Array<{ kind: "text" | "type" | "category" | "dates" | "sort"; value: string }>`.
- `SectionTabs` props: `{ value: Section; onChange(section: Section): void; labels: Record<Section, string> }` rendering four equal-width segments.

- [ ] **Step 1: Write failing summary tests** for default month query (`0`), text/type/category (`3`), custom range, non-default sort, and exact summary item order.
- [ ] **Step 2: Add a failing UI structure guard** proving transaction list header has no inline category chip list, no inline Export button, no inline New transaction button, uses one section-tab component, and contains a floating add button.
- [ ] **Step 3: Run** `cd packages/mobile && bun test lib/finance-filter-summary.test.ts lib/finance-no-accounts-ui.test.ts`; expect RED.
- [ ] **Step 4: Implement** the pure summary helper, one-row `SectionTabs`, filter sheet, compact transaction header, three-column overview and floating add action. Hide month switcher on Reports.
- [ ] **Step 5: Run** focused tests, full tests, both typechecks, targeted lint and `git diff --check`; expect PASS.
- [ ] **Step 6: Build/install** a local debug or release build on the connected device, capture 1260×2800 screenshots for Overview, Transactions, filter sheet, Budgets and Reports, and verify the compact layout against the approved criteria.
- [ ] **Step 7: Commit** `feat: compact expenses layout`.

### Task 5: Compatibility, documentation and final verification

**Files:**
- Modify: `packages/mobile/lib/finance-store.test.ts`
- Modify: `packages/mobile/lib/backup.test.ts`
- Modify: `CLAUDE.md`
- Modify: `docs/superpowers/plans/2026-12-01-expense-tracker-expansion.md`

- [x] **Step 1: Write failing compatibility tests** that a stored ledger containing accounts, account-referenced expenses and transfers loads, mutates one visible expense, writes back, and still contains the original accounts and transfers; also backup round-trip preserves them.
- [x] **Step 2: Run** `cd packages/mobile && bun test lib/finance-store.test.ts lib/backup.test.ts`; expect RED only if mutation or serialization loses hidden data.
- [x] **Step 3: Fix any data-loss path found**; otherwise keep production code unchanged.
- [x] **Step 4: Update `CLAUDE.md`** so the Finance ledger section says accounts/transfers are retained in storage but hidden from the product experience.
- [x] **Step 5: Run** `cd packages/mobile && bun test --coverage`, `bun run typecheck`, and targeted oxlint on changed files; expect all pass and finance pure-module coverage at least 80%.
- [x] **Step 6: Review** with code and security reviewers if worktree isolation works; otherwise record the limitation and perform an explicit self-review.
- [x] **Step 7: Commit** `docs: record hidden account compatibility`.
