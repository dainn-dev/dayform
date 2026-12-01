import { describe, expect, test } from "bun:test";
import { parseBackup } from "./backup";
import { exportBlockedMessage, runImport, type ImportMutate } from "./backup-flow";
import { previewRecoveryItem } from "./recovery";
import { restoredNotice } from "./recovery-messages";
import { snapshotKey, takeSnapshot, type SnapshotStorage } from "./snapshots";
import { MAX_CUSTOM_CATEGORIES, MAX_EXPENSES, MAX_EXPENSES_STORED_BYTES, addExpense, importExpensesState, mergeExpensesState, parseExpensesValue, type Expense, type ExpensesState } from "./expenses";
import { migrateExpensesToFinance } from "./finance-migrate";
import type { FinanceStateV2 } from "./finance-model";
import { utf8Length } from "./text-size";
import type { Task } from "./planner";

const NOW = new Date(2026, 9, 30, 12, 0);
const expense: Expense = { id: "e_abcdefgh", amount: 45000, date: "2026-10-29", category: "food", note: "Lunch", createdAt: "2026-10-29T12:00:00.000Z" };
const legacyLedger: ExpensesState = { items: [expense], categories: [{ id: "x_abcdefgh", name: "Cafe" }] };
const legacyIncoming: ExpensesState = {
  items: [{ ...expense, amount: 99000 }, { ...expense, id: "e_bcdefghi", amount: 52000 }],
  categories: [{ id: "x_abcdefgh", name: "Cafeteria" }, { id: "x_bcdefghi", name: "Tea" }],
};
const toFinance = (legacy: ExpensesState): FinanceStateV2 => migrateExpensesToFinance(legacy);
const ledger = toFinance(legacyLedger);
const incoming = toFinance(legacyIncoming);
const task = (id: string): Task => ({ id, title: `Task ${id}`, date: "2026-10-30", start: "09:00", duration: 30, status: "todo", category: "Work", notes: "", createdAt: "2026-10-01T00:00:00.000Z" });
const mutate: ImportMutate = async update => { update([]); return true; };
const target = (writes: string[] = []) => ({ storage: { setItem: async (_key: string, value: string) => { writes.push(value); } }, now: NOW });

describe("mergeExpensesState", () => {
  test("merge keeps the current row and category when an id already exists, and appends new ones", () => {
    const merged = mergeExpensesState(legacyLedger, legacyIncoming, "merge");
    expect(merged.items.map(row => [row.id, row.amount])).toEqual([["e_abcdefgh", 45000], ["e_bcdefghi", 52000]]);
    expect(merged.categories).toEqual([{ id: "x_abcdefgh", name: "Cafe" }, { id: "x_bcdefghi", name: "Tea" }]);
  });

  test("merge maps incoming rows to the current category when the same name has another id", () => {
    const next: ExpensesState = {
      items: [{ ...expense, id: "e_zzzzzzzz", category: "x_zzzzzzzz" }],
      categories: [{ id: "x_zzzzzzzz", name: "cafe" }],
    };
    const merged = mergeExpensesState(legacyLedger, next, "merge");
    expect(merged.categories).toEqual(legacyLedger.categories);
    expect(merged.items[1].category).toBe("x_abcdefgh");
  });

  test("merge never goes over the item and category limits", () => {
    const full: ExpensesState = {
      items: Array.from({ length: MAX_EXPENSES }, (_, i) => ({ ...expense, id: `e_${String(i).padStart(8, "0")}` })),
      categories: Array.from({ length: MAX_CUSTOM_CATEGORIES }, (_, i) => ({ id: `x_${String(i).padStart(8, "0")}`, name: `C${i}` })),
    };
    expect(mergeExpensesState(full, legacyIncoming, "merge")).toBe(full);
  });

  test("replace returns the incoming ledger", () => {
    expect(mergeExpensesState(legacyLedger, legacyIncoming, "replace")).toBe(legacyIncoming);
  });

  test("never mutates its inputs", () => {
    const before = JSON.stringify([legacyLedger, legacyIncoming]);
    mergeExpensesState(legacyLedger, legacyIncoming, "merge");
    expect(JSON.stringify([legacyLedger, legacyIncoming])).toBe(before);
  });
});

describe("expense ledger storage cap", () => {
  test("rejects a structurally valid ledger that cannot be read back from one AsyncStorage value", () => {
    const items = Array.from({ length: MAX_EXPENSES }, (_, index) => ({
      ...expense,
      id: `e_${index.toString(36).padStart(8, "0")}`,
      note: "x".repeat(200),
    }));
    const oversized = { items, categories: [] };
    expect(utf8Length(JSON.stringify(oversized))).toBeGreaterThan(MAX_EXPENSES_STORED_BYTES);
    expect(parseExpensesValue(oversized)).toMatchObject({ valid: false, lossy: true });
  });
});

/** Rows of about 740 UTF-8 bytes each (a 200-character note of 3-byte characters), so about 2,000 of them reach the cap. */
const heavy = (count: number, prefix = "e", char = "ế"): Expense[] =>
  Array.from({ length: count }, (_, i) => ({ ...expense, id: `${prefix}_${i.toString(36).padStart(8, "0")}`, note: char.repeat(200) }));

describe("expense ledger size on every write", () => {
  test("a merge that would push the stored ledger over the byte cap is refused, not stored", () => {
    const current: ExpensesState = { items: heavy(1900), categories: [] };
    expect(utf8Length(JSON.stringify(current))).toBeLessThan(MAX_EXPENSES_STORED_BYTES);
    const result = importExpensesState(current, { items: heavy(300, "f"), categories: [] }, "merge");
    expect(result).toEqual({ ok: false, reason: "limit" });
  });

  test("adding one more expense past the byte cap is refused", () => {
    const full: ExpensesState = { items: heavy(2077), categories: [] };
    expect(utf8Length(JSON.stringify(full))).toBeLessThanOrEqual(MAX_EXPENSES_STORED_BYTES);
    expect(addExpense(full, { ...expense, id: "e_zzzzzzzz", note: "ế".repeat(200) })).toEqual({ ok: false, reason: "limit" });
  });

  test("a merge that fits is applied", () => {
    expect(importExpensesState(legacyLedger, legacyIncoming, "merge")).toMatchObject({ ok: true });
  });
});

describe("safety copy size", () => {
  test("a replace is refused when the copy of the current data could not be restored (over the backup size limit)", async () => {
    let applied = false;
    // ASCII on purpose: the size check counts characters, and the ledger itself must stay under its own byte cap.
    const bigTasks = [{ ...task("big"), notes: "y".repeat(800_000) }];
    const bigLedger = toFinance({ items: heavy(3000, "e", "a"), categories: [] });
    expect(utf8Length(JSON.stringify(bigLedger))).toBeLessThan(MAX_EXPENSES_STORED_BYTES);
    const readsBigList: ImportMutate = async update => { update(bigTasks); return true; };
    const outcome = await runImport(readsBigList, { tasks: [task("t1")], rejected: 0, finance: incoming }, "replace", {
      ...target(), finance: bigLedger, importFinance: async () => { applied = true; return { ok: true }; },
    });
    expect(outcome).toEqual({ ok: false, reason: "safety-copy-failed" });
    expect(applied).toBe(false);
  });
});

describe("expense backup import", () => {
  test("applies the file's ledger after the tasks, in the same mode", async () => {
    const seen: Array<[FinanceStateV2, string]> = [];
    const outcome = await runImport(mutate, { tasks: [task("t1")], rejected: 0, finance: incoming }, "merge", {
      ...target(), importFinance: async (value, mode) => { seen.push([value, mode]); return { ok: true }; },
    });
    expect(outcome.ok && outcome.finance).toBe("applied");
    expect(seen).toEqual([[incoming, "merge"]]);
  });

  test("a failed or throwing apply is reported and leaves the imported tasks in place", async () => {
    const failed = await runImport(mutate, { tasks: [task("t1")], rejected: 0, finance: incoming }, "merge", { ...target(), importFinance: async () => ({ ok: false }) });
    const thrown = await runImport(mutate, { tasks: [task("t1")], rejected: 0, finance: incoming }, "merge", { ...target(), importFinance: async () => { throw new Error("boom"); } });
    expect(failed.ok && failed.finance).toBe("failed");
    expect(thrown.ok && thrown.finance).toBe("failed");
  });

  test("the v1 Release A payload is accepted as a migrated finance state", () => {
    const v1Backup = JSON.stringify({ format: "dayform-backup", version: 1, tasks: [], expenses: legacyIncoming });
    const parsed = parseBackup(v1Backup);
    expect(parsed.ok && parsed.finance?.transactions.map(row => row.id)).toEqual(["e_abcdefgh", "e_bcdefghi"]);
    expect(parsed.ok && parsed.finance?.accounts).toEqual([]);
  });

  test("a file without finance never touches the ledger", async () => {
    let called = false;
    const outcome = await runImport(mutate, { tasks: [task("t1")], rejected: 0 }, "merge", { ...target(), importFinance: async () => { called = true; return { ok: true }; } });
    expect(called).toBe(false);
    expect(outcome.ok && outcome.finance).toBeUndefined();
  });

  test("an expenses-only file is applied without a task write", async () => {
    let taskWrites = 0;
    const counting: ImportMutate = async update => { taskWrites += 1; update([]); return true; };
    const outcome = await runImport(counting, { tasks: [], rejected: 0, finance: incoming }, "merge", { ...target(), importFinance: async () => ({ ok: true }) });
    expect(outcome).toMatchObject({ ok: true, finance: "applied", financeOnly: true });
    expect(taskWrites).toBe(0);
  });

  test("replacing with an expenses-only file first saves the current ledger as a safety copy", async () => {
    const writes: string[] = [];
    const outcome = await runImport(mutate, { tasks: [], rejected: 0, finance: incoming }, "replace", {
      ...target(writes), finance: ledger, importFinance: async () => ({ ok: true }),
    });
    expect(outcome.ok).toBe(true);
    expect(writes).toHaveLength(1);
    expect(parseBackup(writes[0])).toMatchObject({ ok: true, tasks: [], finance: ledger });
  });

  test("replace is refused when the caller cannot provide a trustworthy current ledger for a safety copy", async () => {
    let applied = false;
    const outcome = await runImport(mutate, { tasks: [], rejected: 0, finance: incoming }, "replace", {
      ...target(), importFinance: async () => { applied = true; return { ok: true }; },
    });
    expect(outcome).toEqual({ ok: false, reason: "safety-copy-failed" });
    expect(applied).toBe(false);
  });

  test("a failed safety copy refuses the replace and changes nothing", async () => {
    let applied = false;
    const outcome = await runImport(mutate, { tasks: [], rejected: 0, finance: incoming }, "replace", {
      storage: { setItem: async () => { throw new Error("full"); } }, now: NOW, finance: ledger,
      importFinance: async () => { applied = true; return { ok: true }; },
    });
    expect(outcome).toEqual({ ok: false, reason: "safety-copy-failed" });
    expect(applied).toBe(false);
  });

  test("a failed apply of an expenses-only file is a failed save", async () => {
    const outcome = await runImport(mutate, { tasks: [], rejected: 0, finance: incoming }, "merge", { ...target(), importFinance: async () => ({ ok: false }) });
    expect(outcome).toEqual({ ok: false, reason: "save-failed" });
  });
});

describe("expense export gate", () => {
  test("an expense ledger alone is something to export, an empty one is not", () => {
    expect(exportBlockedMessage(false, 0, false, true)).toBeNull();
    expect(exportBlockedMessage(false, 0, false, false)).toBe("There are no tasks to export.");
    expect(exportBlockedMessage(true, 0, false, true)).toBe("Your tasks are still loading. Try again in a moment.");
  });
});

function fakeSnapshots() {
  const data = new Map<string, string>();
  const storage: SnapshotStorage & { getItem(key: string): Promise<string | null> } = {
    getAllKeys: async () => [...data.keys()], setItem: async (key, value) => { data.set(key, value); },
    removeItem: async key => { data.delete(key); }, getItem: async key => data.get(key) ?? null,
  };
  return { data, storage };
}

describe("replace with special days and expenses but no tasks", () => {
  const special = { items: [{ id: "s_aaaaaaaa", title: "Linh", kind: "birthday" as const, calendar: "solar" as const, month: 3, day: 15, startYear: 1995, remind: "same-day" as const }] };

  test("saves the current ledger before the file's ledger replaces it", async () => {
    const writes: string[] = [];
    const outcome = await runImport(mutate, { tasks: [], rejected: 0, specialDays: special, finance: incoming }, "replace", {
      ...target(writes), specialDays: { items: [] }, finance: ledger,
      importSpecialDays: async () => ({ ok: true }), importFinance: async () => ({ ok: true }),
    });
    expect(outcome.ok).toBe(true);
    expect(writes.some(text => { const parsed = parseBackup(text); return parsed.ok && parsed.finance?.transactions.length === 1; })).toBe(true);
  });

  test("refuses the replace when the current ledger is unknown, and applies nothing", async () => {
    let applied = false;
    const outcome = await runImport(mutate, { tasks: [], rejected: 0, specialDays: special, finance: incoming }, "replace", {
      ...target(), importSpecialDays: async () => { applied = true; return { ok: true }; }, importFinance: async () => { applied = true; return { ok: true }; },
    });
    expect(outcome).toEqual({ ok: false, reason: "safety-copy-failed" });
    expect(applied).toBe(false);
  });
});

describe("replace with tasks and expenses", () => {
  test("refuses when the current ledger is unknown, before any task is written", async () => {
    let taskWrites = 0;
    const counting: ImportMutate = async update => { taskWrites += 1; update([]); return true; };
    const outcome = await runImport(counting, { tasks: [task("t1")], rejected: 0, finance: incoming }, "replace", {
      ...target(), importFinance: async () => ({ ok: true }),
    });
    expect(outcome).toEqual({ ok: false, reason: "safety-copy-failed" });
    expect(taskWrites).toBe(0);
  });
});

describe("notices name a ledger that was not restored", () => {
  test("a special-days-only or cycle-only restore still says when the expenses failed", () => {
    const summary = { found: 0, skipped: 0, added: 0, updated: 0, unchanged: 0, removed: 0, resulting: 0 };
    const notice = restoredNotice(summary, undefined, { specialDaysOnly: true, finance: "failed" });
    expect(notice.parts.map(part => part.key)).toContain("Finance data could not be restored");
    const cycleNotice = restoredNotice(summary, undefined, { cycleOnly: true, finance: "failed" });
    expect(cycleNotice.parts.map(part => part.key)).toContain("Finance data could not be restored");
  });
});

describe("expense snapshots", () => {
  test("a ledger too big for a snapshot is left out instead of dropping the whole snapshot", async () => {
    const { storage, data } = fakeSnapshots();
    const big = toFinance({
      items: Array.from({ length: 3000 }, (_, i) => ({ ...expense, id: `e_${i.toString(36).padStart(8, "0")}`, note: "x".repeat(150) })),
      categories: [],
    });
    const result = await takeSnapshot(storage, [task("t1")], NOW, undefined, undefined, undefined, big);
    expect(result.kind).toBe("written");
    const parsed = parseBackup(data.get(snapshotKey("2026-10-30")) ?? "");
    expect(parsed.ok && parsed.tasks).toHaveLength(1);
    expect(parsed.ok && parsed.finance).toBeUndefined();
  });

  test("a snapshot keeps the ledger even when there are no tasks, and a recovery preview reads it", async () => {
    const { storage, data } = fakeSnapshots();
    expect((await takeSnapshot(storage, [], NOW, undefined, undefined, undefined, ledger)).kind).toBe("written");
    const key = snapshotKey("2026-10-30");
    expect(parseBackup(data.get(key) ?? "")).toMatchObject({ ok: true, finance: ledger });
    expect(await previewRecoveryItem(storage, key)).toMatchObject({ ok: true, finance: ledger });
  });

  test("with neither tasks nor finance data nothing is written", async () => {
    const { storage } = fakeSnapshots();
    expect((await takeSnapshot(storage, [], NOW, undefined, undefined, undefined, toFinance({ items: [], categories: [] }))).kind).toBe("skipped");
  });
});
