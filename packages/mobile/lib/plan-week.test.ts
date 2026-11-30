import { describe, expect, test } from "bun:test";
import type { Task } from "./planner";
import type { Plan } from "./plans";
import { DEFAULT_PLANS_STATE, addPlan, parsePlansText, recordWeek, setPlanAuto } from "./plans";
import { dueWeek, nextWeek, planTotals, previousWeek, weekReview, weekSlots, weekStarts, weekState } from "./plan-week";
import { createWeek, weekPrompt } from "./plan-weekly";
import type { PlanGenerator } from "./plan-generate";

// 2026-12-07 is a Monday.
const plan: Plan = {
  id: "p_abcdefgh", title: "IELTS", startDate: "2026-12-08", endDate: "2026-12-25", minutesPerDay: 60, weekdays: [1, 3, 5],
  category: "Focus", createdAt: "2026-12-01T00:00:00Z", weekly: true, auto: true, weeks: [],
  milestones: [
    { id: "m_00000000", title: "Listening", outcome: "A", startDate: "2026-12-09", endDate: "2026-12-14" },
    { id: "m_00000001", title: "Reading", outcome: "B", startDate: "2026-12-16", endDate: "2026-12-25" },
  ],
};
const task = (id: string, date: string, status: "todo" | "done", title = id): Task =>
  ({ id, title, date, start: "08:00", duration: 30, status, category: "Focus", createdAt: "2026-12-01T00:00:00Z" }) as Task;

describe("plan weeks", () => {
  test("weeks start on Monday and slots keep to the plan's dates and weekdays", () => {
    expect(weekStarts(plan)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    // Monday 12-07 is before the start, so the first week only has Wednesday and Friday.
    expect(weekSlots(plan, "2026-12-07")).toEqual([
      { date: "2026-12-09", day: 1, milestoneIndex: 0 }, { date: "2026-12-11", day: 2, milestoneIndex: 0 },
    ]);
    expect(weekSlots(plan, "2026-12-14").map(slot => slot.milestoneIndex)).toEqual([0, 1, 1]);
  });

  test("the review counts only this plan's tasks of that week", () => {
    const tasks = [
      task("plan-p_abcdefgh-0:2026-12-09:0", "2026-12-09", "done"), task("plan-p_abcdefgh-0:2026-12-11:0", "2026-12-11", "todo", "Mock test"),
      task("plan-p_other000-0:2026-12-09:0", "2026-12-09", "done"), task("plan-p_abcdefgh-1:2026-12-16:0", "2026-12-16", "done"),
    ];
    expect(weekReview(plan, tasks, "2026-12-07")).toEqual({ total: 2, done: 1, minutesPlanned: 60, minutesDone: 30, missed: ["Mock test"] });
    expect(planTotals(plan, tasks)).toEqual({ total: 3, done: 2 });
  });

  test("due, next and previous weeks follow the recorded weeks", () => {
    expect(dueWeek(plan, "2026-12-08")).toBe("2026-12-07");
    expect(dueWeek({ ...plan, weekly: false }, "2026-12-08")).toBeNull();
    const made = { ...plan, weeks: [{ start: "2026-12-07", createdAt: "x", tasks: 2 }] };
    expect(dueWeek(made, "2026-12-08")).toBeNull();
    expect(nextWeek(made, "2026-12-08")).toBe("2026-12-14");
    expect(previousWeek(made, "2026-12-14")?.start).toBe("2026-12-07");
    expect(weekState(made, "2026-12-07", "2026-12-15")).toBe("done");
    expect(weekState(made, "2026-12-14", "2026-12-15")).toBe("upcoming");
    // Friday is the last study day: on Saturday the current week has nothing left to make.
    expect(dueWeek(plan, "2026-12-12")).toBeNull();
  });

  test("stored weeks survive a round trip, and recordWeek keeps one entry per week", () => {
    const added = addPlan(DEFAULT_PLANS_STATE, plan);
    if (!added.ok) throw new Error("add");
    const once = recordWeek(added.state, plan.id, { start: "2026-12-07", createdAt: "x", tasks: 2 });
    if (!once.ok) throw new Error("record");
    const twice = recordWeek(once.state, plan.id, { start: "2026-12-07", createdAt: "y", tasks: 9 });
    expect(twice.ok && twice.state.items[0].weeks).toEqual([{ start: "2026-12-07", createdAt: "x", tasks: 2 }]);
    expect(parsePlansText(JSON.stringify(once.state)).state).toEqual(once.state);
    expect(setPlanAuto(once.state, plan.id, false).ok).toBe(true);
    expect(setPlanAuto({ items: [{ ...plan, weekly: false }] }, plan.id, true)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("createWeek", () => {
  const config = { baseUrl: "https://x", model: "m", apiKey: "k" };
  const answer = JSON.stringify({ days: [
    { day: 1, tasks: [{ title: "Listen", minutes: 40, steps: ["a"], expected: "e1" }] },
    { day: 2, tasks: [{ title: "Read", minutes: 50, expected: "e2" }] },
  ] });

  test("places the week's tasks on free times and records how the week before went", async () => {
    const made = { ...plan, weeks: [{ start: "2026-12-07", createdAt: "x", tasks: 1 }] };
    const before = [task("plan-p_abcdefgh-0:2026-12-09:0", "2026-12-09", "todo", "Old task")];
    let prompt = "";
    const generate: PlanGenerator = async (_c, messages) => {
      prompt = messages[0].content as string;
      return { content: JSON.stringify({ days: [1, 2, 3].map(day => ({ day, tasks: [{ title: `T${day}`, minutes: 30, expected: "e" }] })) }) };
    };
    const result = await createWeek(made, "2026-12-14", before, { generate, config, language: "en", preferredStart: "08:00", nowIso: "now" });
    expect(prompt).toContain("Last week 0 of 1 tasks were finished");
    expect(prompt).toContain("Old task");
    if (!result.ok) throw new Error(result.reason);
    expect(result.tasks.map(t => [t.id, t.start])).toEqual([
      ["plan-p_abcdefgh-0:2026-12-14:0", "08:00"], ["plan-p_abcdefgh-1:2026-12-16:0", "08:00"], ["plan-p_abcdefgh-1:2026-12-18:0", "08:00"],
    ]);
    expect(result.week).toEqual({ start: "2026-12-14", createdAt: "now", tasks: 3, prevDone: 0, prevTotal: 1 });
  });

  test("the first week says so, and keeps steps", async () => {
    expect(weekPrompt(plan, "2026-12-07", null, "en")).toContain("This is the first week.");
    const result = await createWeek(plan, "2026-12-07", [], { generate: async () => ({ content: answer }), config, language: "en", preferredStart: "08:00", nowIso: "now" });
    expect(result.ok && result.tasks[0].checklist).toEqual([{ text: "a", done: false }]);
    expect(result.ok && result.week.prevTotal).toBeUndefined();
  });

  test("a missing day is asked again, a bad key is not retried", async () => {
    let calls = 0;
    const partial: PlanGenerator = async () => { calls += 1; return { content: calls === 1 ? JSON.stringify({ days: [{ day: 1, tasks: [{ title: "x", minutes: 30, expected: "e" }] }] }) : answer }; };
    expect((await createWeek(plan, "2026-12-07", [], { generate: partial, config, language: "en", preferredStart: "08:00", nowIso: "now" })).ok).toBe(true);
    expect(calls).toBe(2);
    let tries = 0;
    const denied: PlanGenerator = async () => { tries += 1; throw Object.assign(new Error("Invalid key"), { status: 401 }); };
    expect(await createWeek(plan, "2026-12-07", [], { generate: denied, config, language: "en", preferredStart: "08:00", nowIso: "now" })).toEqual({ ok: false, reason: "provider", detail: "Invalid key" });
    expect(tries).toBe(1);
  });
});
