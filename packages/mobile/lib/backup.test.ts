import { describe, test, expect } from "bun:test";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  MAX_BACKUP_BYTES,
  backupFileName,
  mergeBackup,
  parseBackup,
  serializeBackup,
} from "./backup";
import { MAX_RECORDS, taskSchema } from "./task-storage";
import { addDays, dateKey, type Task } from "./planner";
import { DEFAULT_CATEGORIES_STATE, type CategoriesState } from "./categories";
import { DEFAULT_CYCLE_STATE, MAX_PERIODS, type CycleState } from "./cycle";
import { EMPTY_FINANCE_STATE, type FinanceStateV2 } from "./finance-model";
import { HEALTH_DATA_NOTICE } from "./backup";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    date: "2026-03-02",
    start: "09:00",
    duration: 30,
    status: "todo",
    category: "Work",
    notes: "",
    createdAt: "2026-03-01T08:00:00.000Z",
    ...overrides,
  };
}

const NOW = new Date(2026, 2, 5, 23, 30);
const STAMP = "2026-03-02T12:00:00.000Z";
const finance: FinanceStateV2 = {
  ...EMPTY_FINANCE_STATE,
  accounts: [{ id: "a_abcdefgh", name: "Cash", type: "cash", openingBalance: 100000, archived: false, createdAt: STAMP, updatedAt: STAMP }],
  transactions: [{
    id: "e_abcdefgh", type: "expense", amount: 45000, date: "2026-03-02", categoryId: "food", accountId: "a_abcdefgh",
    sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "", createdAt: STAMP, updatedAt: STAMP,
  }],
  categories: [{ id: "x_abcdefgh", scope: "expense", name: "Coffee", archived: false, custom: true }],
};
const legacyExpenses = {
  items: [{ id: "e_abcdefgh", amount: 45000, date: "2026-03-02", category: "food", note: "Lunch", createdAt: STAMP }],
  categories: [{ id: "x_abcdefgh", name: "Coffee" }],
};
const envelope = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, tasks: [], ...extra });

describe("serializeBackup", () => {
  test("writes the envelope with pretty JSON and an ISO exportedAt", () => {
    const text = serializeBackup([task("a")], NOW);
    const value = JSON.parse(text);
    expect(value.format).toBe("dayform-backup");
    expect(value.version).toBe(1);
    expect(value.exportedAt).toBe(NOW.toISOString());
    expect(value.tasks).toEqual([task("a")]);
    expect(text).toContain("\n  ");
  });

  test("does not mutate its input", () => {
    const tasks = [task("a"), task("b")];
    const snapshot = JSON.stringify(tasks);
    serializeBackup(tasks, NOW);
    expect(JSON.stringify(tasks)).toBe(snapshot);
  });
});

describe("parseBackup", () => {
  test("round trips serialize -> parse, including optional fields", () => {
    const tasks = [
      task("a"),
      task("b", { date: null, start: null }),
      task("c", { remind: 15, seriesId: "s1", repeat: "weekly" }),
    ];
    expect(parseBackup(serializeBackup(tasks, NOW))).toEqual({ ok: true, tasks, rejected: 0 });
  });

  test("accepts a bare array of tasks (raw storage format)", () => {
    const tasks = [task("a"), task("b")];
    expect(parseBackup(JSON.stringify(tasks))).toEqual({ ok: true, tasks, rejected: 0 });
  });

  test("accepts an empty backup", () => {
    expect(parseBackup(envelope())).toEqual({ ok: true, tasks: [], rejected: 0 });
    expect(parseBackup("[]")).toEqual({ ok: true, tasks: [], rejected: 0 });
  });

  test.each(["", "{", "not json", "undefined"])("reports invalid-json for %p", text => {
    expect(parseBackup(text)).toEqual({ ok: false, reason: "invalid-json" });
  });

  test.each(["null", "5", '"text"', "true"])("reports wrong-format for JSON primitive %s", text => {
    expect(parseBackup(text)).toEqual({ ok: false, reason: "wrong-format" });
  });

  test("reports wrong-format for an object without or with another format", () => {
    expect(parseBackup("{}")).toEqual({ ok: false, reason: "wrong-format" });
    expect(parseBackup(JSON.stringify({ tasks: [], version: 1 }))).toEqual({ ok: false, reason: "wrong-format" });
    expect(parseBackup(envelope({ format: "other" }))).toEqual({ ok: false, reason: "wrong-format" });
  });

  test("reports wrong-format when tasks is not an array or version is not a positive integer", () => {
    expect(parseBackup(envelope({ tasks: {} }))).toEqual({ ok: false, reason: "wrong-format" });
    expect(parseBackup(envelope({ tasks: "x" }))).toEqual({ ok: false, reason: "wrong-format" });
    for (const version of [0, -1, 1.5, "1", null]) {
      expect(parseBackup(envelope({ version }))).toEqual({ ok: false, reason: "wrong-format" });
    }
  });

  test("reports unsupported-version for a newer version", () => {
    expect(parseBackup(envelope({ version: BACKUP_VERSION + 1 }))).toEqual({
      ok: false,
      reason: "unsupported-version",
    });
  });

  test("reports too-large above MAX_RECORDS, accepts exactly MAX_RECORDS", () => {
    const filler = Array.from({ length: MAX_RECORDS + 1 }, (_, i) => ({ id: String(i) }));
    expect(parseBackup(JSON.stringify(filler))).toEqual({ ok: false, reason: "too-large" });
    expect(parseBackup(envelope({ tasks: filler }))).toEqual({ ok: false, reason: "too-large" });
    const atLimit = parseBackup(JSON.stringify(filler.slice(0, MAX_RECORDS)));
    expect(atLimit).toEqual({ ok: true, tasks: [], rejected: MAX_RECORDS });
  });

  test("refuses text over MAX_BACKUP_BYTES before parsing, accepts exactly the limit", () => {
    const padded = (length: number) => "[]" + " ".repeat(length - 2);
    expect(parseBackup(padded(MAX_BACKUP_BYTES + 1))).toEqual({ ok: false, reason: "too-large" });
    expect(parseBackup("x".repeat(MAX_BACKUP_BYTES + 1))).toEqual({ ok: false, reason: "too-large" });
    expect(parseBackup(padded(MAX_BACKUP_BYTES))).toEqual({ ok: true, tasks: [], rejected: 0 });
  });

  test("counts invalid records as rejected and keeps valid ones", () => {
    const text = serializeBackup([task("a")], NOW).replace(
      '"tasks": [',
      '"tasks": [null, 7, {"id":"x"}, {"id":"bad","title":"t","date":"2026-02-30","start":"09:00","duration":30,"status":"todo","category":"Work","notes":"","createdAt":"z"},',
    );
    expect(parseBackup(text)).toEqual({ ok: true, tasks: [task("a")], rejected: 4 });
  });

  test("keeps the first of duplicate ids and counts the rest as rejected", () => {
    const first = task("a", { title: "first" });
    const second = task("a", { title: "second" });
    expect(parseBackup(JSON.stringify([first, task("b"), second]))).toEqual({
      ok: true,
      tasks: [first, task("b")],
      rejected: 1,
    });
  });

  test("strips unknown fields through the shared schema", () => {
    const result = parseBackup(JSON.stringify([{ ...task("a"), extra: 1 }]));
    expect(result).toEqual({ ok: true, tasks: [task("a")], rejected: 0 });
  });

  test("never throws on hostile input", () => {
    for (const text of ["[[[[", '{"format":"dayform-backup","version":1,"tasks":[[],{},null]}', "\u0000", "💥"]) {
      expect(() => parseBackup(text)).not.toThrow();
    }
  });
});

describe("finance in a backup", () => {
  test("round trips finance next to tasks", () => {
    const parsed = parseBackup(serializeBackup([task("a")], NOW, { finance }));
    expect(parsed).toEqual({ ok: true, tasks: [task("a")], rejected: 0, finance });
  });

  test("round trips hidden accounts, account references and transfers unchanged", () => {
    const stamp = "2026-03-02T12:00:00.000Z";
    const hidden: FinanceStateV2 = {
      ...finance,
      accounts: [...finance.accounts, { ...finance.accounts[0], id: "a_bankaaaa", name: "Bank" }],
      transactions: [...finance.transactions, { id: "t_abcdefgh", type: "transfer", amount: 5000, date: "2026-03-03", categoryId: null, accountId: null, sourceAccountId: finance.accounts[0].id, destinationAccountId: "a_bankaaaa", note: "Move", merchant: "", createdAt: stamp, updatedAt: stamp }],
    };
    expect(parseBackup(serializeBackup([], NOW, { finance: hidden }))).toEqual({ ok: true, tasks: [], rejected: 0, finance: hidden });
  });

  test("writes no finance key for an empty ledger, and an old file has none", () => {
    expect(JSON.parse(serializeBackup([task("a")], NOW, { finance: EMPTY_FINANCE_STATE }))).not.toHaveProperty("finance");
    expect(parseBackup(serializeBackup([task("a")], NOW))).toEqual({ ok: true, tasks: [task("a")], rejected: 0 });
  });

  test("a ledger with only an account, or only a custom category, is still written", () => {
    expect(JSON.parse(serializeBackup([], NOW, { finance: { ...EMPTY_FINANCE_STATE, accounts: finance.accounts } }))).toHaveProperty("finance");
    expect(JSON.parse(serializeBackup([], NOW, { finance: { ...EMPTY_FINANCE_STATE, categories: finance.categories } }))).toHaveProperty("finance");
  });

  test("a Release A backup with the v1 `expenses` field is read as a migrated finance ledger", () => {
    const parsed = parseBackup(envelope({ expenses: legacyExpenses }));
    expect(parsed.ok && parsed.finance?.transactions).toEqual([{
      id: "e_abcdefgh", type: "expense", amount: 45000, date: "2026-03-02", categoryId: "food", accountId: null,
      sourceAccountId: null, destinationAccountId: null, note: "Lunch", merchant: "", createdAt: STAMP, updatedAt: STAMP,
    }]);
    expect(parsed.ok && parsed.finance?.accounts).toEqual([]);
  });

  test("when a file has both fields, finance wins and the legacy field is ignored", () => {
    const parsed = parseBackup(envelope({ finance, expenses: { items: "broken" } }));
    expect(parsed).toEqual({ ok: true, tasks: [], rejected: 0, finance });
  });

  test("a malformed legacy `expenses` field rejects the backup too", () => {
    expect(parseBackup(envelope({ expenses: { items: "x", categories: [] } }))).toEqual({ ok: false, reason: "wrong-format" });
  });

  test("a file with finance and no tasks is valid", () => {
    const parsed = parseBackup(serializeBackup([], NOW, { finance }));
    expect(parsed).toEqual({ ok: true, tasks: [], rejected: 0, finance });
  });

  test("rejects a finance ledger with an invalid row instead of silently importing a partial ledger", () => {
    const bad = { ...finance.transactions[0], id: "e_zzzzzzzz", amount: -5 };
    const text = envelope({ finance: { ...finance, transactions: [...finance.transactions, bad] } });
    expect(parseBackup(text)).toEqual({ ok: false, reason: "wrong-format" });
  });

  test("measures the backup size in UTF-8 bytes, not JavaScript characters", () => {
    const multibyteRoom = Math.floor((MAX_BACKUP_BYTES - 2) / 3) + 1;
    const text = `["${"ế".repeat(multibyteRoom)}"]`;
    expect(text.length).toBeLessThanOrEqual(MAX_BACKUP_BYTES);
    expect(parseBackup(text)).toEqual({ ok: false, reason: "too-large" });
  });

  test("a malformed or over-limit finance object rejects the backup instead of silently omitting it", () => {
    for (const value of [{ ...finance, transactions: "x" }, { version: 2, transactions: [] }, { ...finance, version: 3 }, [], 5, "x"]) {
      expect(parseBackup(envelope({ finance: value }))).toEqual({ ok: false, reason: "wrong-format" });
    }
  });
});

describe("mergeBackup", () => {
  test("replace returns the incoming tasks only, with counts versus the current ones", () => {
    const current = [task("a"), task("b", { title: "old" })];
    const incoming = [task("b", { title: "new" }), task("a"), task("c")];
    const result = mergeBackup(current, incoming, "replace");
    expect(result.tasks).toEqual(incoming);
    expect(result).toMatchObject({ added: 1, updated: 1, unchanged: 1 });
  });

  test("merge keeps existing order, updates differing records, appends new ones", () => {
    const current = [task("a"), task("b"), task("z")];
    const incoming = [task("c"), task("b", { title: "changed" }), task("a"), task("d")];
    const result = mergeBackup(current, incoming, "merge");
    expect(result.tasks.map(t => t.id)).toEqual(["a", "b", "z", "c", "d"]);
    expect(result.tasks[1].title).toBe("changed");
    expect(result).toMatchObject({ added: 2, updated: 1, unchanged: 1 });
  });

  test("merge into an empty list adds everything", () => {
    const incoming = [task("a"), task("b")];
    expect(mergeBackup([], incoming, "merge")).toEqual({ tasks: incoming, added: 2, updated: 0, unchanged: 0 });
  });

  test("merge with an empty backup keeps everything unchanged", () => {
    const current = [task("a")];
    expect(mergeBackup(current, [], "merge")).toEqual({ tasks: current, added: 0, updated: 0, unchanged: 0 });
  });

  test("replace with an empty backup empties the list", () => {
    expect(mergeBackup([task("a")], [], "replace")).toEqual({ tasks: [], added: 0, updated: 0, unchanged: 0 });
  });

  test("treats missing and null optional fields as identical", () => {
    const current = [task("a")];
    const incoming = [task("a", { remind: null, seriesId: null, repeat: null })];
    expect(mergeBackup(current, incoming, "merge")).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
  });

  test("detects a difference in an optional field", () => {
    const result = mergeBackup([task("a")], [task("a", { remind: 5 })], "merge");
    expect(result).toMatchObject({ updated: 1, unchanged: 0 });
    expect(result.tasks[0].remind).toBe(5);
  });

  test("duplicate ids inside the incoming list keep the first", () => {
    const result = mergeBackup([], [task("a", { title: "one" }), task("a", { title: "two" })], "merge");
    expect(result.tasks.map(t => t.title)).toEqual(["one"]);
    expect(result.added).toBe(1);
  });

  test("is pure: inputs are not mutated", () => {
    const current = [task("a"), task("b")];
    const incoming = [task("a", { title: "x" }), task("c")];
    const before = JSON.stringify([current, incoming]);
    const result = mergeBackup(current, incoming, "merge");
    expect(JSON.stringify([current, incoming])).toBe(before);
    expect(result.tasks).not.toBe(current);
    expect(mergeBackup(current, incoming, "merge")).toEqual(result);
  });
});

describe("backupFileName", () => {
  test("uses the local date parts, zero padded", () => {
    expect(backupFileName(new Date(2026, 0, 5, 0, 5))).toBe("dayform-backup-2026-01-05.json");
    expect(backupFileName(new Date(2026, 11, 31, 23, 59, 59))).toBe("dayform-backup-2026-12-31.json");
  });
});

describe("mergeBackup field comparison", () => {
  const variants: Record<string, unknown> = {
    id: "other", title: "Other", date: "2026-03-03", start: "10:00", duration: 45, status: "done",
    category: "Personal", notes: "changed", createdAt: "2026-03-02T08:00:00.000Z",
    remind: 5, seriesId: "series", repeat: "daily", repeatUntil: "2026-12-31",
    checklist: [{ text: "Step", done: true }],
  };
  const full = task("a", { remind: 15, seriesId: "s", repeat: "weekly" });

  test("has a variant for every schema field, so none escapes the comparison", () => {
    expect(Object.keys(variants).sort()).toEqual(Object.keys(taskSchema.shape).sort());
  });

  for (const key of Object.keys(taskSchema.shape)) {
    if (key === "id") continue;
    test(`a changed ${key} counts as an update`, () => {
      const changed = { ...full, [key]: variants[key] } as Task;
      const result = mergeBackup([full], [changed], "merge");
      expect({ updated: result.updated, unchanged: result.unchanged }).toEqual({ updated: 1, unchanged: 0 });
    });
  }

  test("identical tasks count as unchanged", () => {
    expect(mergeBackup([full], [{ ...full }], "merge").unchanged).toBe(1);
  });
});

describe("serializeBackup compact", () => {
  test("has no indentation, is smaller, and parses to the same tasks", () => {
    const tasks = Array.from({ length: 20 }, (_, i) => task(`t${i}`));
    const pretty = serializeBackup(tasks, NOW);
    const compact = serializeBackup(tasks, NOW, { compact: true });
    expect(compact).not.toContain("\n");
    expect(compact.length).toBeLessThan(pretty.length * 0.8);
    expect(parseBackup(compact)).toEqual({ ok: true, tasks, rejected: 0 });
    expect(JSON.parse(compact).exportedAt).toBe(NOW.toISOString());
  });

  test("pretty stays the default when the option is omitted or false", () => {
    expect(serializeBackup([task("a")], NOW, { compact: false })).toBe(serializeBackup([task("a")], NOW));
  });
});

describe("backup categories", () => {
  const categories: CategoriesState = {
    custom: [{ id: "c_gym00000", name: "Gym", color: "coral", icon: "barbell-outline" }],
    hidden: ["Wellness"],
    renamed: { Work: "Day job" },
  };

  test("are exported only when customised", () => {
    expect(JSON.parse(serializeBackup([task("a")], NOW, { categories })).categories).toEqual(categories);
    expect("categories" in JSON.parse(serializeBackup([task("a")], NOW, { categories: DEFAULT_CATEGORIES_STATE }))).toBe(false);
    expect("categories" in JSON.parse(serializeBackup([task("a")], NOW))).toBe(false);
  });

  test("round trip through compact and pretty output", () => {
    const tasks = [task("a", { category: "c_gym00000" })];
    for (const compact of [true, false]) {
      expect(parseBackup(serializeBackup(tasks, NOW, { categories, compact }))).toEqual({ ok: true, tasks, rejected: 0, categories });
    }
  });

  test("a backup whose tasks use custom ids but has no categories field still imports", () => {
    const tasks = [task("a", { category: "c_gym00000" }), task("b", { category: "c_other000" })];
    const result = parseBackup(serializeBackup(tasks, NOW));
    expect(result).toEqual({ ok: true, tasks, rejected: 0 });
    expect(result.ok && "categories" in result).toBe(false);
  });

  test("a bare array or a non-object categories value carries no categories", () => {
    expect(parseBackup(JSON.stringify([task("a")]))).toEqual({ ok: true, tasks: [task("a")], rejected: 0 });
    for (const value of [null, 5, "x", [], true]) {
      expect(parseBackup(envelope({ categories: value }))).toEqual({ ok: true, tasks: [], rejected: 0 });
    }
  });

  test("imported categories are validated with the stored-data limits", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: `c_${String(i).padStart(8, "0")}`, name: `Name ${i}`, color: "sky", icon: "book-outline",
    }));
    const result = parseBackup(envelope({
      categories: {
        custom: [...many, { id: "Work", name: "Hijack", color: "sky", icon: "book-outline" }],
        hidden: ["Focus", "Nope"],
        renamed: { Work: "x".repeat(100), Nope: "y" },
      },
    }));
    if (!result.ok || result.categories === undefined) throw new Error("expected categories");
    expect(result.categories.custom).toHaveLength(12);
    expect(result.categories.hidden).toEqual(["Focus"]);
    expect(result.categories.renamed).toEqual({ Work: "x".repeat(24) });
  });

  test("the file size cap still applies when categories are present", () => {
    expect(parseBackup(envelope({ categories }) + " ".repeat(MAX_BACKUP_BYTES))).toEqual({ ok: false, reason: "too-large" });
  });
});

describe("backup period tracker data", () => {
  const cycle: CycleState = {
    ...DEFAULT_CYCLE_STATE,
    enabled: true,
    acknowledged: true,
    periods: [{ start: "2026-08-05", end: "2026-08-09" }, { start: "2026-09-02" }],
    reminders: { ...DEFAULT_CYCLE_STATE.reminders, daysBefore: 2, notifyFertile: true, neutralText: false },
  };

  test("is exported only when the tracker is on or holds a period, with a health-data warning in the file", () => {
    const value = JSON.parse(serializeBackup([task("a")], NOW, { cycle }));
    expect(value.cycle).toEqual(cycle);
    expect(value.containsHealthData).toBe(true);
    expect(value.notice).toBe(HEALTH_DATA_NOTICE);
    expect(HEALTH_DATA_NOTICE.toLowerCase()).toContain("health data");
    expect(HEALTH_DATA_NOTICE.toLowerCase()).toContain("not encrypted");
    const periodsOnly = { ...DEFAULT_CYCLE_STATE, periods: [{ start: "2026-09-02" }] };
    expect("cycle" in JSON.parse(serializeBackup([task("a")], NOW, { cycle: periodsOnly }))).toBe(true);
    for (const text of [
      serializeBackup([task("a")], NOW, { cycle: DEFAULT_CYCLE_STATE }),
      serializeBackup([task("a")], NOW),
    ]) {
      const plain = JSON.parse(text);
      expect(["cycle", "containsHealthData", "notice"].some(key => key in plain)).toBe(false);
    }
  });

  test("round trip through compact and pretty output, next to categories", () => {
    const categories: CategoriesState = { custom: [], hidden: ["Wellness"], renamed: {} };
    for (const compact of [true, false]) {
      expect(parseBackup(serializeBackup([task("a")], NOW, { cycle, categories, compact }))).toEqual({
        ok: true, tasks: [task("a")], rejected: 0, categories, cycle,
      });
    }
  });

  test("a file without a cycle field, a bare array or a non-object value carries none", () => {
    const plain = parseBackup(serializeBackup([task("a")], NOW));
    expect(plain).toEqual({ ok: true, tasks: [task("a")], rejected: 0 });
    expect(plain.ok && "cycle" in plain).toBe(false);
    expect(parseBackup(JSON.stringify([task("a")]))).toEqual({ ok: true, tasks: [task("a")], rejected: 0 });
    for (const value of [null, 5, "x", [], true]) {
      expect(parseBackup(envelope({ cycle: value }))).toEqual({ ok: true, tasks: [], rejected: 0 });
    }
  });

  test("imported tracker data is validated with the stored-data limits", () => {
    const result = parseBackup(envelope({
      cycle: {
        enabled: "yes",
        acknowledged: true,
        periods: [
          { start: "2026-02-30" }, { start: "2026-09-02", end: "2026-09-04" }, { start: "2026-09-03" },
          { start: "2026-08-05", end: "2026-09-30" }, 7, null, { start: "2026-10-01" },
        ],
        defaults: { cycleLength: 400, periodLength: 5 },
        reminders: { daysBefore: 9, time: "99:99", notifyFertile: true },
        lock: { enabled: false, timeoutSec: 7 },
        showOnTimeline: true,
      },
    }));
    if (!result.ok || result.cycle === undefined) throw new Error("expected cycle data");
    expect(result.cycle.enabled).toBe(false);
    expect(result.cycle.acknowledged).toBe(true);
    expect(result.cycle.periods).toEqual([{ start: "2026-09-02", end: "2026-09-04" }, { start: "2026-10-01" }]);
    expect(result.cycle.defaults).toEqual({ cycleLength: 28, periodLength: 5 });
    expect(result.cycle.reminders).toEqual({ ...DEFAULT_CYCLE_STATE.reminders, notifyFertile: true });
    expect(result.cycle.lock).toEqual({ enabled: false, timeoutSec: 60 });
    expect(result.cycle.showOnTimeline).toBe(true);
  });

  test("a hostile cycle object cannot pollute prototypes or smuggle extra fields", () => {
    const text = '{"format":"dayform-backup","version":1,"tasks":[],"cycle":{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"extra":1,"enabled":true,"periods":[{"start":"2026-09-02","__proto__":{"polluted":true}}]}}';
    const result = parseBackup(text);
    if (!result.ok || result.cycle === undefined) throw new Error("expected cycle data");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(result.cycle).sort()).toEqual(Object.keys(DEFAULT_CYCLE_STATE).sort());
    expect(result.cycle.periods).toEqual([{ start: "2026-09-02" }]);
    expect(result.cycle.enabled).toBe(true);
  });

  test("a huge periods array is capped at MAX_PERIODS (newest kept)", () => {
    // 15-day spacing keeps the newest 240 inside the ten-year window the parser applies, relative to today.
    const count = MAX_PERIODS + 60;
    const periods = Array.from({ length: count }, (_, i) => ({ start: addDays(dateKey(new Date()), -(count - 1 - i) * 15) }));
    const result = parseBackup(envelope({ cycle: { periods } }));
    if (!result.ok || result.cycle === undefined) throw new Error("expected cycle data");
    expect(result.cycle.periods).toHaveLength(MAX_PERIODS);
    expect(result.cycle.periods.at(-1)).toEqual(periods.at(-1));
  });

  test("the file size cap still applies when tracker data is present", () => {
    expect(parseBackup(envelope({ cycle }) + " ".repeat(MAX_BACKUP_BYTES))).toEqual({ ok: false, reason: "too-large" });
  });
});
