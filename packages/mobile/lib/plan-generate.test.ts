import { describe, expect, test } from "bun:test";
import { capMilestones, fitDay, fitDays, generatePlan, MAX_ATTEMPTS, MAX_CHUNK_DAYS, MAX_PLAN_TASKS, tasksPerDay, type PlanGenerator, type PlanProgress } from "./plan-generate";

const config = { baseUrl: "https://example.invalid/v1", model: "test", apiKey: "test" };
const request = (days: number) => ({ title: "IELTS 7.0", days, minutesPerDay: 60, language: "en" as const });

type Script = {
  phases: { title: string; days: number; outcome: string }[];
  milestonesOf: (phase: string) => { title: string; days: number; outcome: string }[];
};

/** A fake provider that answers each stage by reading the stage marker the prompt carries. */
function fakeProvider(script: Script, log: string[] = []): PlanGenerator {
  return async (_config, messages) => {
    const prompt = String(messages.at(-1)?.content ?? "");
    const stage = /STAGE:(\w+)/.exec(prompt)?.[1] ?? "unknown";
    log.push(stage);
    if (stage === "phases") return { content: JSON.stringify({ summary: "Plan", phases: script.phases }) };
    if (stage === "milestones") {
      const phase = /PHASE:"([^"]+)"/.exec(prompt)?.[1] ?? "";
      return { content: JSON.stringify({ milestones: script.milestonesOf(phase) }) };
    }
    const range = /DAYS:(\d+)-(\d+)/.exec(prompt);
    if (!range) return { content: "{}" };
    const from = Number(range[1]);
    const to = Number(range[2]);
    if (stage === "tasks") {
      return { content: JSON.stringify({ days: Array.from({ length: to - from + 1 }, (_, i) => ({ day: from + i, tasks: [{ title: `Task ${from + i}`, minutes: 30 }] })) }) };
    }
    return { content: JSON.stringify({ days: Array.from({ length: to - from + 1 }, (_, i) => ({ day: from + i, tasks: [{ steps: [`Step for ${from + i}`], expected: `Result ${from + i}` }] })) }) };
  };
}

describe("generatePlan", () => {
  test("calls the stages in order: phases, milestones per phase, tasks, then details", async () => {
    const log: string[] = [];
    const generate = fakeProvider({
      phases: [{ title: "Foundation", days: 2, outcome: "Basics" }, { title: "Practice", days: 2, outcome: "Fluency" }],
      milestonesOf: phase => [{ title: `${phase} milestone`, days: 2, outcome: `${phase} done` }],
    }, log);
    const result = await generatePlan(request(4), config, generate);
    expect(result.ok).toBe(true);
    expect(log).toEqual(["phases", "milestones", "milestones", "tasks", "details", "tasks", "details"]);
    if (!result.ok) return;
    expect(result.plan.milestones.map(m => m.title)).toEqual(["Foundation milestone", "Practice milestone"]);
    expect(result.plan.milestones[1].days.map(d => d.day)).toEqual([1, 2]);
    expect(result.plan.milestones[0].days[0].tasks[0]).toMatchObject({ title: "Task 1", minutes: 30, steps: ["Step for 1"], expected: "Result 1" });
  });

  test("never asks the provider for more than one chunk of days at a time", async () => {
    const sizes: number[] = [];
    const base = fakeProvider({
      phases: [{ title: "All", days: 60, outcome: "Done" }],
      milestonesOf: () => [{ title: "Big", days: 60, outcome: "Done" }],
    });
    const generate: PlanGenerator = async (cfg, messages, onText, signal) => {
      const range = /DAYS:(\d+)-(\d+)/.exec(String(messages.at(-1)?.content ?? ""));
      if (range) sizes.push(Number(range[2]) - Number(range[1]) + 1);
      return base(cfg, messages, onText, signal);
    };
    const result = await generatePlan(request(60), config, generate);
    expect(result.ok).toBe(true);
    expect(sizes.length).toBeGreaterThan(2);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_CHUNK_DAYS);
    if (result.ok) expect(result.plan.milestones[0].days).toHaveLength(60);
  });

  test("reports progress for every stage", async () => {
    const seen: string[] = [];
    const generate = fakeProvider({ phases: [{ title: "Only", days: 2, outcome: "Done" }], milestonesOf: () => [{ title: "M", days: 2, outcome: "Done" }] });
    await generatePlan(request(2), config, generate, undefined, progress => seen.push(progress.message));
    expect(seen).toContain("Planning phases");
    expect(seen).toContain("Planning milestones");
    expect(seen).toContain("Planning daily tasks");
    expect(seen).toContain("Writing task details");
    expect(seen.at(-1)).toBe("Plan ready");
  });

  test("reports the results of every call as the plan grows", async () => {
    const seen: PlanProgress[] = [];
    const generate = fakeProvider({
      phases: [{ title: "Foundation", days: 2, outcome: "Basics" }, { title: "Practice", days: 9, outcome: "Fluency" }],
      milestonesOf: phase => [{ title: `${phase} milestone`, days: phase === "Foundation" ? 2 : 9, outcome: "x" }],
    });
    const result = await generatePlan(request(11), config, generate, undefined, progress => seen.push(progress));
    expect(result.ok).toBe(true);
    // Phases are shown as soon as their call answers, before any milestone exists.
    const firstMilestoneCall = seen.find(p => p.message === "Planning milestones")!;
    expect(firstMilestoneCall.phases.map(p => p.title)).toEqual(["Foundation", "Practice"]);
    expect(firstMilestoneCall.summary).toBe("Plan");
    expect(firstMilestoneCall.totalCalls).toBeNull();
    // The latest outline's titles are reported while its details are written.
    const details = seen.find(p => p.message === "Writing task details")!;
    expect(details.latestTasks).toEqual(["Task 1", "Task 2"]);
    expect(details.milestones.map(m => m.state)).toEqual(["working", "waiting"]);
    // 1 phases + 2 milestones + 2 x (1 chunk + 2 chunks) = 9 calls.
    const last = seen.at(-1)!;
    expect(last.totalCalls).toBe(9);
    expect(last.calls).toBe(9);
    expect(last.milestones.map(m => [m.state, m.tasks, m.daysDone])).toEqual([["done", 2, 2], ["done", 9, 9]]);
    // Progress only grows, and every report is a copy the caller may keep.
    seen.forEach((p, i) => { if (i > 0) expect(p.calls).toBeGreaterThanOrEqual(seen[i - 1].calls); });
    expect(firstMilestoneCall.milestones).toEqual([]);
  });

  test("asks again after malformed answers, then gives up as invalid and names the step", async () => {
    let calls = 0;
    const generate: PlanGenerator = async () => { calls += 1; return { content: "not json" }; };
    expect(await generatePlan(request(4), config, generate)).toEqual({ ok: false, reason: "invalid", stage: "Planning phases" });
    expect(calls).toBe(MAX_ATTEMPTS);
  });

  test("rescales phases and milestones whose days do not add up", async () => {
    const generate = fakeProvider({
      phases: [{ title: "Short", days: 2, outcome: "x" }, { title: "Long", days: 3, outcome: "y" }],
      milestonesOf: () => [{ title: "M1", days: 1, outcome: "x" }, { title: "M2", days: 1, outcome: "x" }],
    });
    const result = await generatePlan(request(10), config, generate);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.phases.reduce((sum, p) => sum + p.days, 0)).toBe(10);
    expect(result.plan.milestones.reduce((sum, m) => sum + m.days.length, 0)).toBe(10);
  });

  test("a 24-week plan of 5 days a week stays within the task limit even when the model gives 3 tasks a day", async () => {
    const base = fakeProvider({ phases: [{ title: "All", days: 120, outcome: "7.0" }], milestonesOf: () => [{ title: "M", days: 120, outcome: "x" }] });
    const greedy: PlanGenerator = async (cfg, messages, onText, signal) => {
      const prompt = String(messages.at(-1)?.content ?? "");
      const range = /STAGE:tasks DAYS:(\d+)-(\d+)/.exec(prompt);
      if (!range) return base(cfg, messages, onText, signal);
      const from = Number(range[1]);
      const to = Number(range[2]);
      return { content: JSON.stringify({ days: Array.from({ length: to - from + 1 }, (_, i) => ({ day: from + i, tasks: [1, 2, 3].map(n => ({ title: `T${n}`, minutes: 40 })) })) }) };
    };
    const result = await generatePlan(request(120), config, greedy);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const days = result.plan.milestones.flatMap(m => m.days);
    expect(days).toHaveLength(120);
    expect(days.reduce((sum, day) => sum + day.tasks.length, 0)).toBeLessThanOrEqual(MAX_PLAN_TASKS);
    days.forEach(day => expect(day.tasks.reduce((sum, task) => sum + task.minutes, 0)).toBeLessThanOrEqual(60));
  });

  test("details that never fit keep the tasks with the milestone's outcome", async () => {
    const base = fakeProvider({ phases: [{ title: "P", days: 2, outcome: "x" }], milestonesOf: () => [{ title: "M", days: 2, outcome: "Can speak" }] });
    const generate: PlanGenerator = async (cfg, messages, onText, signal) =>
      /STAGE:details/.test(String(messages[0]?.content ?? "")) ? { content: "nope" } : base(cfg, messages, onText, signal);
    const result = await generatePlan(request(2), config, generate);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plan.milestones[0].days[0].tasks[0]).toMatchObject({ title: "Task 1", expected: "Can speak" });
  });

  test("sends a failed request again instead of dropping the plan", async () => {
    const base = fakeProvider({ phases: [{ title: "P", days: 2, outcome: "x" }], milestonesOf: () => [{ title: "M", days: 2, outcome: "x" }] });
    let failures = 0;
    const flaky: PlanGenerator = async (cfg, messages, onText, signal) => {
      if (failures < 2) { failures += 1; throw new Error("network"); }
      return base(cfg, messages, onText, signal);
    };
    expect((await generatePlan(request(2), config, flaky)).ok).toBe(true);
    const down: PlanGenerator = async () => { throw new Error("network"); };
    expect(await generatePlan(request(2), config, down)).toEqual({ ok: false, reason: "provider", stage: "Planning phases" });
  });

  test("stops when cancelled", async () => {
    const controller = new AbortController();
    const base = fakeProvider({ phases: [{ title: "P", days: 2, outcome: "x" }], milestonesOf: () => [{ title: "M", days: 2, outcome: "x" }] });
    const generate: PlanGenerator = async (cfg, messages, onText, signal) => { controller.abort(); return base(cfg, messages, onText, signal); };
    expect(await generatePlan(request(2), config, generate, controller.signal)).toEqual({ ok: false, reason: "cancelled" });
  });
});

describe("plan repairs", () => {
  test("tasksPerDay keeps days x tasks within MAX_PLAN_TASKS", () => {
    expect(tasksPerDay(20)).toBe(3);
    expect(tasksPerDay(120)).toBe(2);
    expect(tasksPerDay(168)).toBe(1);
    for (const days of [1, 40, 100, 101, 150, 168]) expect(days * tasksPerDay(days)).toBeLessThanOrEqual(MAX_PLAN_TASKS);
  });

  test("fitDays rescales to the exact total and keeps at least one day each", () => {
    const fitted = fitDays([{ days: 30 }, { days: 30 }, { days: 1 }], 120)!;
    expect(fitted.reduce((sum, item) => sum + item.days, 0)).toBe(120);
    expect(Math.min(...fitted.map(item => item.days))).toBeGreaterThanOrEqual(1);
    expect(fitDays([{ days: 50 }, { days: 90 }], 120)!.map(item => item.days).reduce((a, b) => a + b, 0)).toBe(120);
    expect(fitDays([{ days: 1 }, { days: 1 }, { days: 1 }], 2)).toBeNull();
    expect(fitDays([{ days: 4 }, { days: 6 }], 10)).toEqual([{ days: 4 }, { days: 6 }]);
  });

  test("capMilestones folds extra milestones into the last kept one", () => {
    const items = [1, 2, 3, 4, 5].map(days => ({ title: `M${days}`, days, outcome: "x" }));
    const capped = capMilestones(items, 4);
    expect(capped.map(m => m.days)).toEqual([1, 2, 3, 9]);
  });

  test("fitDay trims tasks and minutes to the daily limit", () => {
    const day = { day: 1, tasks: [{ title: "a", minutes: 40 }, { title: "b", minutes: 40 }, { title: "c", minutes: 40 }] };
    const fitted = fitDay(day, 2, 60);
    expect(fitted.tasks.map(task => task.title)).toEqual(["a", "b"]);
    expect(fitted.tasks.reduce((sum, task) => sum + task.minutes, 0)).toBeLessThanOrEqual(60);
  });
});
