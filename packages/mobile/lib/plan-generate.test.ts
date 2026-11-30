import { describe, expect, test } from "bun:test";
import { generatePlan, MAX_CHUNK_DAYS, type PlanGenerator } from "./plan-generate";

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
    await generatePlan(request(2), config, generate, undefined, message => seen.push(message));
    expect(seen).toContain("Planning phases");
    expect(seen).toContain("Planning milestones");
    expect(seen).toContain("Planning daily tasks");
    expect(seen).toContain("Writing task details");
  });

  test("retries one malformed answer, then gives up as invalid", async () => {
    let calls = 0;
    const generate: PlanGenerator = async () => ({ content: (calls += 1) >= 1 ? "not json" : "" });
    expect(await generatePlan(request(4), config, generate)).toEqual({ ok: false, reason: "invalid" });
    expect(calls).toBe(2);
  });

  test("rejects phases that do not add up to the requested study days", async () => {
    const generate = fakeProvider({ phases: [{ title: "Short", days: 2, outcome: "x" }], milestonesOf: () => [] });
    expect(await generatePlan(request(4), config, generate)).toEqual({ ok: false, reason: "invalid" });
  });

  test("stops when cancelled", async () => {
    const controller = new AbortController();
    const base = fakeProvider({ phases: [{ title: "P", days: 2, outcome: "x" }], milestonesOf: () => [{ title: "M", days: 2, outcome: "x" }] });
    const generate: PlanGenerator = async (cfg, messages, onText, signal) => { controller.abort(); return base(cfg, messages, onText, signal); };
    expect(await generatePlan(request(2), config, generate, controller.signal)).toEqual({ ok: false, reason: "cancelled" });
  });
});
