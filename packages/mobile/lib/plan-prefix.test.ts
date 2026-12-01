import { describe, expect, test } from "bun:test";
import { assignPlanPrefixes, planPrefix, prefixPlanTasks, prefixedTitle } from "./plan-prefix";
import type { Plan } from "./plans";
import type { Task } from "./planner";

const storedPlan = (id: string, title: string, prefix?: string): Plan => ({
  id, title, startDate: "2026-12-01", endDate: "2026-12-02", minutesPerDay: 30, weekdays: [1],
  category: "Focus", createdAt: "2026-11-30T00:00:00.000Z", milestones: [{ id: "m_aaaaaaaa", title: "One", outcome: "Done", startDate: "2026-12-01", endDate: "2026-12-02" }],
  ...(prefix ? { prefix } : {}),
});

const storedTask = (id: string, title: string): Task => ({
  id, title, date: "2026-12-01", start: "09:00", duration: 30, status: "todo", category: "Focus", notes: "", createdAt: "2026-11-30T00:00:00.000Z",
});


describe("old plan migration", () => {
  test("assigns unique prefixes while preserving prefixes already stored", () => {
    const plans = [storedPlan("p_aaaaaaaa", "Học Devops", "HD"), storedPlan("p_bbbbbbbb", "Học Data"), storedPlan("p_cccccccc", "Học Devops")];
    expect(assignPlanPrefixes(plans).map(plan => plan.prefix)).toEqual(["HD", "HDA", "HDS"]);
  });

  test("does not give an old plan a prefix already stored by a later plan", () => {
    const plans = [storedPlan("p_aaaaaaaa", "Học Devops"), storedPlan("p_bbbbbbbb", "Học Data", "HD")];
    expect(assignPlanPrefixes(plans).map(plan => plan.prefix)).toEqual(["HDS", "HD"]);
  });

  test("prefixes old plan tasks and leaves unrelated tasks unchanged", () => {
    const plans = assignPlanPrefixes([storedPlan("p_aaaaaaaa", "Học Devops")]);
    const tasks = [storedTask("plan-p_aaaaaaaa-0:2026-12-01:0", "Cài Docker"), storedTask("ordinary", "Cài Docker")];
    expect(prefixPlanTasks(tasks, plans).map(task => task.title)).toEqual(["HD: Cài Docker", "Cài Docker"]);
  });

  test("does not prefix a migrated task twice", () => {
    const plans = assignPlanPrefixes([storedPlan("p_aaaaaaaa", "Học Devops")]);
    const tasks = [storedTask("plan-p_aaaaaaaa-0:2026-12-01:0", "HD: Cài Docker")];
    expect(prefixPlanTasks(tasks, plans)).toBe(tasks);
  });
});


describe("planPrefix", () => {
  test("uses the initials of the words", () => {
    expect(planPrefix("Học Devops", [])).toBe("HD");
    expect(planPrefix("IELTS 7.0", [])).toBe("I7");
  });

  test("folds accents and đ", () => {
    expect(planPrefix("đọc sách Việt", [])).toBe("DSV");
  });

  test("adds the last letter of the title when the prefix is taken", () => {
    expect(planPrefix("Học Devops", ["HD"])).toBe("HDS");
  });

  test("keeps adding letters from the end while it is still taken", () => {
    expect(planPrefix("Học Devops", ["HD", "HDS"])).toBe("HDSP");
  });

  test("compares taken prefixes ignoring case", () => {
    expect(planPrefix("Học Devops", ["hd"])).toBe("HDS");
  });

  test("falls back to a number when every letter is used", () => {
    expect(planPrefix("Go", ["G", "GO", "GOG"])).toBe("G2");
  });

  test("never returns an empty prefix", () => {
    expect(planPrefix("???", [])).toBe("PL");
  });

  test("a long title is capped to six initials", () => {
    expect(planPrefix("a b c d e f g h", [])).toBe("ABCDEF");
  });
});

describe("prefixedTitle", () => {
  test("joins the prefix and the title", () => {
    expect(prefixedTitle("HD", "Cài Docker")).toBe("HD: Cài Docker");
  });
  test("leaves the title alone without a prefix", () => {
    expect(prefixedTitle(undefined, "Cài Docker")).toBe("Cài Docker");
  });
});
