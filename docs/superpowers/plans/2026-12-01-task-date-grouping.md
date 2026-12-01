# Task Date Grouping Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each scheduled date once above the first visible task for that day on the Tasks screen.

**Architecture:** Add a pure helper to determine whether a row begins a new visible date group. Keep the existing flat `SectionList`; use the row index to compare each scheduled task with its previous visible row.

**Tech Stack:** TypeScript, React Native, Expo, Bun test

**Spec:** `docs/superpowers/specs/2026-12-01-task-date-grouping-design.md`

## Global Constraints

- Do not alter task storage or ordering.
- Backlog rows never receive a date heading.
- Search, filter, and paging group only the currently visible rows.

## Review Focus

- First scheduled task must show its date.
- Consecutive tasks on the same date must not repeat it.
- First task after a date change must show the new date.
- Backlog rows must remain unlabeled.
- Empty and single-row scheduled sections must render safely.

---

### Task 1: Visible date-group boundaries

**Files:**
- Modify: `packages/mobile/lib/explore-groups.ts`
- Test: `packages/mobile/lib/explore-groups.test.ts`
- Modify: `packages/mobile/app/(tabs)/explore.tsx`

**Interfaces:**
- Produces: `startsDateGroup(task: Task, previous: Task | undefined): boolean`

- [x] **Step 1: Write failing tests** for first scheduled row, same-date rows, changed-date rows, and missing dates.
- [x] **Step 2: Run** `cd packages/mobile && bun test lib/explore-groups.test.ts` and confirm failure because the helper is missing.
- [x] **Step 3: Implement** `startsDateGroup` as a pure comparison of `task.date` and `previous?.date`.
- [x] **Step 4: Update** Tasks screen rendering so only the first visible scheduled task of each date receives `dateLabel`; keep Backlog unchanged.
- [x] **Step 5: Run** targeted tests, `bun run typecheck`, and relevant lint; report unrelated pre-existing failures explicitly.
- [x] **Step 6: Request code review** for the changed helper, tests, and Tasks screen.

**Verification (2026-12-01):** RED confirmed with missing `startsDateGroup` export; focused suite 18/18, full mobile suite 3,891/3,891, both TypeScript programs, and targeted oxlint pass. Review found no blocking issue; grouping is derived from `section.data` plus the `SectionList` item index, so paging/search/filter boundaries use only currently visible rows.
