# Simplify Expenses Without Accounts

## Intent

Make Expenses a simple personal income-and-spending log. The user records what came in or went out, without choosing wallets, bank accounts, or transfers.

## User experience

Expenses keeps four sections: Overview, Transactions, Budgets, and Reports.

- Remove the Accounts section.
- New and edited transactions support only Expense and Income.
- Remove account, source-account, and destination-account fields from the editor.
- Remove Transfer from type pickers and filters.
- Remove account filters, balances, unassigned-account warnings, and Leo account-balance questions.
- Reports show income, expense, net cash flow, category breakdown, trends, and recent transactions, but no account-balance card.
- CSV exports only visible expense/income rows and removes account/source/destination columns.

## Data compatibility and safety

The v2 storage schema remains readable and backward compatible. Existing accounts and transfer rows are preserved in storage, backups, recovery copies, and snapshots; they are not deleted or rewritten by this change.

- Existing expense/income rows keep their stored account references but the UI ignores them.
- Existing transfer rows remain stored but are hidden from transaction lists, reports, search results, Leo, and new CSV exports.
- New expense/income rows use `accountId: null` and are accepted as normal records.
- Import and restore continue accepting older finance backups containing accounts and transfers.
- The model and parser retain account/transfer fields so an older app or later recovery tool can still read the preserved data.

## Internal calculation rules

- Income, expense, net cash flow, budgets, category totals, and trends continue to exclude transfers, as they do now.
- Account balance APIs may remain internally for backward compatibility tests, but no product UI calls them.
- Finance reports no longer need to expose account balances to screens or Leo; removing the public report field is optional if retaining it reduces migration risk, but it must not be rendered.

## Approaches considered

1. Hide only the Accounts tab. Rejected because account pickers, transfers, filters, balances, and Leo would still expose the unwanted concept.
2. Delete account and transfer data from the schema. Rejected because upgrades, backup restore, and rollback could lose user data.
3. Remove accounts/transfers from the experience while preserving them in storage. Chosen because it gives the simple product requested without destructive migration.

## Non-goals

- No currency conversion or multi-currency support.
- No bank sync, credit-card debt model, or account reconciliation.
- No destructive cleanup of historical account/transfer records.
- No version bump or APK release until implementation and verification are complete.

## Approved compact layout (device review)

The vivo V2352A screenshot at 1260×2800 confirmed the old page pushes content below the fold: section chips wrap to two rows, overview metrics stack vertically, and transaction filters occupy the full first viewport.

- Replace section chips with one equal-width four-segment control: Overview, Transactions, Budgets, Reports. Labels stay on one line; selected state remains accessible.
- Show the month switcher on Overview, Transactions and Budgets only. Reports uses its own period presets.
- Render Overview income, expense and net as three compact columns in one card, followed immediately by Quick Expense.
- Transactions header is one compact row: persistent search input, Filter button with active-filter count, and Export menu/button.
- Move type, date range, category and sort controls into a modal filter sheet. Show a one-line summary of active filters above the first transaction.
- Remove inline filter chips, inline Export scope, inline Export button and inline New transaction button from the list header.
- Add a floating `+` button above the tab bar for a new transaction, using the existing themed FAB dimensions and bottom-inset calculation.
- The first transaction/day heading must be visible in the first viewport on a normal phone when the list is non-empty.
- Leo remains an overlay; the compact layout must leave transaction rows visible even when Leo shows a bubble.

## Acceptance criteria

- A user can add, edit, delete, search, filter, report, export, and ask Leo about expense/income data without seeing any account or transfer control or wording.
- Existing account and transfer records survive load, backup round-trip, restore, and restart unchanged.
- Transfers never affect spending, income, budgets, or net cash flow.
- Full tests and both TypeScript programs pass; finance pure-module coverage remains at least 80%.
