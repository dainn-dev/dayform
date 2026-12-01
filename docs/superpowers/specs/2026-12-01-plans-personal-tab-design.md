# Move Study Plans to Personal — Design

- **Intent:** Put the Lộ trình entry point in the Personal tab so Statistics remains focused on statistics.
- **Goals:** Add a Personal menu page with a launch button for the existing `PlanFormSheet` and a saved-plan count; remove the launch button from `GoalsCard`.
- **Non-goals:** No changes to plan generation, persistence (`dayform.plans.v1`), task scheduling, Leo's chat entry point, or plan-management behavior.
- **Approach:** Reuse the current Personal settings-page registry and existing plan sheet. Other options—adding a new tab or embedding a full management interface—are unnecessary for this navigation-only request and would expand the UI scope.
- **Constraints:** Follow the existing `MENU_ROWS`/`SETTINGS_PAGES` structure; add Vietnamese translations for new strings; preserve the plan provider and storage untouched.
- **Implementation calls:** Add a `plans` page slug in the Personal menu, expose plan count in menu inputs using `usePlans()`, register a simple `PlansSection` with count and CTA, and remove plan-specific local state/imports from `GoalsCard` while retaining goal editing.
