import { describe, expect, test } from "bun:test";
import { DEFAULT_PLANS_STATE, addPlan, parsePlansText, removePlan, type Plan } from "./plans";
import { parsePlanAnswer } from "./plan-schema";
import { planTasks } from "./plan-schedule";

const plan: Plan = {
  id: "p_aaaaaaaa", title: "IELTS 7.0", level: "5.5", startDate: "2026-12-01", endDate: "2026-12-22",
  minutesPerDay: 60, weekdays: [1, 2, 3, 4, 5], category: "Focus", createdAt: "2026-11-30T00:00:00.000Z",
  milestones: [{ id: "m_aaaaaaaa", title: "Listening", outcome: "Score 28/40", startDate: "2026-12-01", endDate: "2026-12-22" }],
};

describe("plans store rules", () => {
  test("adding the same plan id again is idempotent", () => {
    const state = { items: [plan] };
    expect(addPlan(state, plan)).toEqual({ ok: true, state, id: plan.id });
  });

  test("adds and removes a plan", () => {
    const added = addPlan(DEFAULT_PLANS_STATE, plan);
    expect(added).toEqual({ ok: true, state: { items: [plan] }, id: plan.id });
    if (!added.ok) throw new Error("not added");
    expect(removePlan(added.state, plan.id)).toEqual({ ok: true, state: DEFAULT_PLANS_STATE });
    expect(removePlan(DEFAULT_PLANS_STATE, plan.id)).toEqual({ ok: false, reason: "unknown" });
  });

  test("drops an invalid plan when reading storage", () => {
    const text = JSON.stringify({ items: [plan, { ...plan, id: "bad" }] });
    expect(parsePlansText(text)).toEqual({ state: { items: [plan] }, valid: true, lossy: true });
  });
});

describe("AI plan parsing", () => {
  test("rejects duplicate study days", () => {
    const day = { day: 1, tasks: [{ title: "A", minutes: 30, expected: "Done" }] };
    expect(parsePlanAnswer(JSON.stringify({ days: [day, day] }), "days", 60)).toEqual({ ok: false, reason: "invalid" });
  });
  test("extracts milestones and daily tasks from fenced JSON", () => {
    const milestones = parsePlanAnswer("```json\n{\"summary\":\"A plan\",\"milestones\":[{\"title\":\"Listening\",\"days\":2,\"outcome\":\"Score 28/40\",\"focus\":[\"Section 1\"]}]}\n```", "milestones");
    expect(milestones).toMatchObject({ ok: true, data: { milestones: [{ title: "Listening", days: 2, outcome: "Score 28/40" }] } });
    const days = parsePlanAnswer("{\"days\":[{\"day\":1,\"tasks\":[{\"title\":\"Practice\",\"minutes\":45,\"steps\":[\"Do it\"],\"expected\":\"Finish one section\"}]}]}", "days");
    expect(days).toMatchObject({ ok: true, data: { days: [{ day: 1, tasks: [{ minutes: 45, expected: "Finish one section" }] }] } });
  });

  test("rejects a daily total above the user's limit", () => {
    const result = parsePlanAnswer("{\"days\":[{\"day\":1,\"tasks\":[{\"title\":\"A\",\"minutes\":40,\"expected\":\"Done\"},{\"title\":\"B\",\"minutes\":30,\"expected\":\"Done\"}]}]}", "days", 60);
    expect(result).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("plan scheduling", () => {
  test("starts the next milestone after the previous study days", () => {
    const day = { day: 1, tasks: [{ title: "Practice", minutes: 30, expected: "Done" }] };
    const result = planTasks({ planId: "p_aaaaaaaa", category: "Focus", startDate: "2026-12-01", weekdays: [1, 2, 3, 4, 5], preferredStart: "09:00", nowIso: "2026-11-30T00:00:00.000Z", existing: [], milestones: [{ id: "m_aaaaaaaa", days: [day] }, { id: "m_bbbbbbbb", days: [day] }] });
    expect(result.map(task => task.date)).toEqual(["2026-12-01", "2026-12-02"]);
  });
  test("rounds a preferred start up to the next quarter hour", () => {
    const result = planTasks({ planId: "p_aaaaaaaa", category: "Focus", startDate: "2026-12-01", weekdays: [2], preferredStart: "09:07", nowIso: "2026-11-30T00:00:00.000Z", existing: [], milestones: [{ id: "m_aaaaaaaa", days: [{ day: 1, tasks: [{ title: "Practice", minutes: 30, expected: "Done" }] }] }] });
    expect(result[0].start).toBe("09:15");
  });

  test("puts the plan's prefix in front of every task title", () => {
    const tasks = planTasks({
      planId: "p_aaaaaaaa", prefix: "HD", category: "Focus", startDate: "2026-12-01", weekdays: [2], preferredStart: "09:00", nowIso: "2026-11-30T00:00:00.000Z", existing: [],
      milestones: [{ id: "m_aaaaaaaa", days: [{ day: 1, tasks: [{ title: "Cài Docker", minutes: 30, expected: "Done" }] }] }],
    });
    expect(tasks[0].title).toBe("HD: Cài Docker");
  });

  test("keeps a plan's prefix when stored and reads older plans without one", () => {
    const text = JSON.stringify({ items: [{ ...plan, prefix: "HD" }, { ...plan, id: "p_bbbbbbbb" }] });
    const items = parsePlansText(text).state.items;
    expect(items.map(item => item.prefix)).toEqual(["HD", undefined]);
  });

  test("maps numbered study days to selected weekdays and avoids overlaps", () => {
    const tasks = planTasks({
      planId: "p_aaaaaaaa", category: "Focus", startDate: "2026-12-01", weekdays: [1, 3], preferredStart: "09:00", nowIso: "2026-11-30T00:00:00.000Z",
      milestones: [{ id: "m_aaaaaaaa", days: [{ day: 1, tasks: [{ title: "Practice", minutes: 60, steps: ["Review"], expected: "One section done" }] }] }],
      existing: [{ id: "busy", title: "Busy", date: "2026-12-02", start: "09:00", duration: 30, status: "todo", category: "Work", notes: "", createdAt: "2026-11-30T00:00:00.000Z" }],
    });
    expect(tasks).toMatchObject([{ id: "plan-p_aaaaaaaa-0:2026-12-02:0", date: "2026-12-02", start: "09:30", duration: 60, checklist: [{ text: "Review", done: false }] }]);
    expect(tasks[0].notes).toContain("One section done");
  });
});
