# Task Date Grouping Design

## Intent
Make the Tasks screen easier to scan by showing each scheduled date once above the first visible task for that day instead of repeating the date above every task.

## Scope
- Keep the existing Backlog and Scheduled sections, sorting, paging, searching, and filtering.
- Backlog rows continue without date labels.
- In Scheduled, derive a date label only when the current visible task's date differs from the previous visible scheduled task's date.
- Recompute grouping from the current visible rows after paging, searching, or filtering.

## Approach
Use the current flat Scheduled section and mark only the first row of each consecutive date group. This preserves the existing `SectionList` paging and empty-state behavior, unlike introducing nested date sections.

## Non-goals
No changes to task ordering, stored task data, timeline display, or date formatting.
