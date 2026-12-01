# Personal Study Plans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move the study-plan entry point from Statistics to a dedicated Personal menu page without changing plan data or generation.

**Architecture:** Reuse `PlanFormSheet` and `PlansProvider`; add a Personal page slug/menu row/section, and expose only the saved plan count to the menu summary. Remove the plan CTA from `GoalsCard` while keeping goal editing intact.

**Tech Stack:** Expo React Native, TypeScript, Bun tests.

**Spec:** `docs/superpowers/specs/2026-12-01-plans-personal-tab-design.md`

## Global Constraints
- Do not change the `dayform.plans.v1` storage format or plan generation/task scheduling behavior.
- Preserve the existing Leo chat entry point to `PlanFormSheet`.
- Add Vietnamese translations for newly introduced UI strings.
- Follow the typed `PageSlug` / `SETTINGS_PAGES` registry contract.

## Review Focus
- Menu page remains registered and routable: assert menu registry and `findPage` behavior.
- Plan count handles zero, one and plural values: test summary formatting.
- Removing the Statistics CTA does not remove goal editing or Leo access: inspect imports/entry points and run suite.
- New page copy has Vietnamese translation: the strict translator in `settings-menu.test.ts` covers it.

---

### Task 1: Add Lộ trình to Personal menu

**Files:**
- Modify: `packages/mobile/lib/settings-menu.ts`
- Modify: `packages/mobile/components/menu/use-menu-inputs.ts`
- Modify: `packages/mobile/lib/settings-menu.test.ts`
- Modify: `packages/mobile/lib/i18n/plans.ts`

**Interfaces:** `MenuInputs.planCount: number`; new row id/slug `plans`, placed in the `tasks` group; summary uses translated singular/plural count strings.

- [ ] Add tests for menu row order, plans route lookup, and zero/one/many plan-count summary.
- [ ] Run `cd packages/mobile && bun test lib/settings-menu.test.ts` and verify the new assertions fail.
- [ ] Add `plans` to `PageSlug`, `MenuInputs`, `MENU_ROWS`, and `SUMMARIES`; consume `usePlans()` in `useMenuInputs()` and pass `items.length` as `planCount`.
- [ ] Add Vietnamese translations for the row title and count summary copy.
- [ ] Run the focused test and verify it passes.

### Task 2: Add the Personal page and remove the Stats entry point

**Files:**
- Create: `packages/mobile/components/personal/PlansSection.tsx`
- Modify: `packages/mobile/components/personal/sections.tsx`
- Modify: `packages/mobile/components/stats/GoalsCard.tsx`

**Interfaces:** `PlansSection()` reads `usePlans()`, renders saved-plan information and a button that opens the existing `PlanFormSheet`.

- [ ] Register `plans: single(PlansSection)` in `SETTINGS_PAGES`.
- [ ] Implement the section: saved count and the CTA; reuse `PlanFormSheet` unchanged.
- [ ] Remove `PlanFormSheet` import, planning state, CTA and conditional sheet from `GoalsCard`; keep the goals editor and progress UI.
- [ ] Run `cd packages/mobile && bun test` and `bun run typecheck`; fix failures before completion.
