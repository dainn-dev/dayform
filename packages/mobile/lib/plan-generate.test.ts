import { describe, expect, test } from "bun:test";
import { generatePlan, type PlanGenerator } from "./plan-generate";

const config = { baseUrl: "https://example.invalid/v1", model: "test", apiKey: "test" };
const outline = JSON.stringify({ milestones: [{ title: "Basics", days: 2, outcome: "Deploy a service", focus: ["Linux"] }] });
const daily = JSON.stringify({ days: [
  { day: 1, tasks: [{ title: "Practice Linux", minutes: 30, expected: "Create a user" }] },
  { day: 2, tasks: [{ title: "Build a service", minutes: 45, expected: "Service responds locally" }] },
] });

describe("generatePlan", () => {
  test("generates the outline and daily tasks in two calls", async () => {
    let calls = 0;
    const generate: PlanGenerator = async () => ({ content: calls++ === 0 ? outline : daily });
    const result = await generatePlan({ title: "Learn DevOps", days: 2, minutesPerDay: 60, language: "en" }, config, generate);
    expect(result).toMatchObject({ ok: true, plan: { milestones: [{ title: "Basics", days: [{ day: 1 }, { day: 2 }] }] } });
    expect(calls).toBe(2);
  });

  test("retries malformed JSON once", async () => {
    let calls = 0;
    const generate: PlanGenerator = async () => ({ content: calls++ === 0 ? "not json" : outline });
    const result = await generatePlan({ title: "Learn DevOps", days: 2, minutesPerDay: 60, language: "en" }, config, generate);
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(calls).toBe(4);
  });

  test("rejects an outline that does not cover the requested study days", async () => {
    const generate: PlanGenerator = async () => ({ content: outline });
    expect(await generatePlan({ title: "Learn DevOps", days: 3, minutesPerDay: 60, language: "en" }, config, generate)).toEqual({ ok: false, reason: "invalid" });
  });
});
