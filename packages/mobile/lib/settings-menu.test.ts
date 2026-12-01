import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Colors } from "../constants/palettes";
import { extraTranslations } from "./i18n";
import { DEFAULT_SETTINGS, mergeSettings, type DeepPartial, type Settings } from "./settings";
import {
  MENU_GROUPS, MENU_ROWS, PAGE_SLUGS, findPage, menuGroups, rowHref, summaryFor,
  type MenuInputs, type MenuRowId,
} from "./settings-menu";

const identity = (text: string) => text;
const strict = (text: string): string => {
  const value = extraTranslations[text];
  if (value === undefined) throw new Error(`missing translation: ${text}`);
  return value;
};

function inputs(patch: DeepPartial<Settings> = {}, extra: Partial<MenuInputs> = {}): MenuInputs {
  return {
    settings: mergeSettings(DEFAULT_SETTINGS, patch),
    themePreference: "system",
    language: "en",
    categoryCount: 4,
    categoryName: id => id,
    specialDayCount: 0,
    sshHostCount: 0,
    planCount: 0,
    version: "1.2.1",
    updateLine: null,
    cycle: { ready: true, enabled: false, lockEnabled: false },
    timeFormat: "24h",
    duration: minutes => `${minutes} min`,
    time: value => value,
    t: identity,
    ...extra,
  };
}
const say = (id: MenuRowId, patch: DeepPartial<Settings> = {}, extra: Partial<MenuInputs> = {}) => summaryFor(id, inputs(patch, extra));

describe("registry", () => {
  test("every row has a unique id, a known group, a title and a one-word-ish slug", () => {
    expect(new Set(MENU_ROWS.map(row => row.id)).size).toBe(MENU_ROWS.length);
    const groups = new Set(MENU_GROUPS.map(group => group.id));
    for (const row of MENU_ROWS) {
      expect(groups.has(row.group)).toBe(true);
      expect(row.title.length).toBeGreaterThan(0);
      expect(row.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });

  test("groups appear in the designed order and none is empty", () => {
    expect(MENU_GROUPS.map(group => group.id)).toEqual(["personalise", "tasks", "reminders", "health", "data", "app"]);
    for (const group of MENU_GROUPS) expect(group.rows.length).toBeGreaterThan(0);
    expect(MENU_GROUPS.flatMap(group => group.rows)).toHaveLength(MENU_ROWS.length);
  });

  test("lists the pages of the design in order", () => {
    expect(MENU_GROUPS.map(group => group.rows.map(row => row.id))).toEqual([
      ["appearance", "assistant", "ssh", "cultivation"],
      ["new-tasks", "calendar", "categories", "plans", "expenses"],
      ["notifications", "widget"],
      ["cycle", "cycle-tracking"],
      ["backup"],
      ["updates", "about"],
    ]);
  });

  test("PAGE_SLUGS holds each page once", () => {
    expect(new Set(PAGE_SLUGS).size).toBe(PAGE_SLUGS.length);
    for (const row of MENU_ROWS) expect(PAGE_SLUGS).toContain(row.slug);
  });

  test("icons are real Ionicons glyphs and tints are palette tints in both schemes", () => {
    const glyphs = JSON.parse(readFileSync(
      join(import.meta.dir, "../../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json"), "utf8",
    )) as Record<string, number>;
    for (const row of MENU_ROWS) {
      expect(glyphs[row.icon]).toBeDefined();
      expect(row.icon.endsWith("-outline")).toBe(true);
      expect(Colors.light.category[row.tint]).toBeDefined();
      expect(Colors.dark.category[row.tint]).toBeDefined();
    }
  });
});

describe("findPage", () => {
  test("returns the first row of a slug", () => {
    expect(findPage("calendar")?.id).toBe("calendar");
    expect(findPage("cycle")?.id).toBe("cycle");
  });

  test("a merged page's old slug opens the page that now holds it", () => {
    const merged: Array<[string, MenuRowId]> = [
      ["language", "appearance"], ["greeting", "appearance"],
      ["special-days", "categories"], ["habits", "categories"],
      ["archive", "backup"], ["recovery", "backup"],
    ];
    for (const [old, now] of merged) expect(findPage(old)?.id).toBe(now);
  });

  test("is null for anything that is not a page", () => {
    for (const slug of ["", "nope", "constructor", "__proto__", "toString", "Calendar", "calendar/"]) expect(findPage(slug)).toBeNull();
    expect(findPage(undefined)).toBeNull();
    expect(findPage(["calendar"])).toBeNull();
  });
});

describe("menuGroups", () => {
  test("hides the cycle-tracking row until tracking is on", () => {
    const off = menuGroups(inputs()).find(group => group.id === "health")!;
    expect(off.rows.map(row => row.id)).toEqual(["cycle"]);
    const on = menuGroups(inputs({}, { cycle: { ready: true, enabled: true, lockEnabled: false } })).find(group => group.id === "health")!;
    expect(on.rows.map(row => row.id)).toEqual(["cycle", "cycle-tracking"]);
  });

  test("hides it while the cycle state is still loading", () => {
    const loading = menuGroups(inputs({}, { cycle: { ready: false, enabled: true, lockEnabled: true } })).find(group => group.id === "health")!;
    expect(loading.rows.map(row => row.id)).toEqual(["cycle"]);
  });
});

describe("rowHref", () => {
  test("pages open /settings/<slug>", () => {
    expect(rowHref("calendar", inputs())).toBe("/settings/calendar");
    expect(rowHref("about", inputs())).toBe("/settings/about");
    expect(rowHref("expenses", inputs())).toBe("/expenses");
    expect(rowHref("plans", inputs())).toBe("/plans");
  });

  test("the cycle row opens the tracker only when it is on and loaded", () => {
    expect(rowHref("cycle", inputs())).toBe("/settings/cycle");
    expect(rowHref("cycle", inputs({}, { cycle: { ready: false, enabled: true, lockEnabled: false } }))).toBe("/settings/cycle");
    expect(rowHref("cycle", inputs({}, { cycle: { ready: true, enabled: true, lockEnabled: false } }))).toBe("/cycle");
  });

  test("cycle-tracking always opens its settings page", () => {
    expect(rowHref("cycle-tracking", inputs({}, { cycle: { ready: true, enabled: true, lockEnabled: true } }))).toBe("/settings/cycle");
  });
});

describe("summaries", () => {
  test("appearance joins the theme, the accent and the language", () => {
    expect(say("appearance")).toBe("System · Violet · English");
    expect(say("appearance", { accent: "forest" }, { themePreference: "dark" })).toBe("Dark · Forest · English");
    expect(say("appearance", { accent: "blossom" }, { themePreference: "light" })).toBe("Light · Blossom · English");
  });

  test("appearance names the current language in itself, whatever the translator does", () => {
    expect(say("appearance", {}, { language: "vi", t: text => (text === "System" ? "Hệ thống" : text === "Violet" ? "Tím" : "never used") })).toBe("Hệ thống · Tím · Tiếng Việt");
  });

  test("assistant names it and says whether the AI chat is on", () => {
    expect(say("assistant")).toBe("Leo · AI off");
    expect(say("assistant", { assistant: { name: "Mây" }, ai: { enabled: true } })).toBe("Mây · AI on");
    expect(say("assistant", { assistant: { enabled: false } })).toBe("Hidden");
  });

  test("new tasks shows the default duration and category", () => {
    expect(say("new-tasks", { defaults: { duration: 45, category: "Work" } }, { categoryName: id => id.toUpperCase() })).toBe("45 min · WORK");
  });

  test("calendar shows the visible window and the week start", () => {
    expect(say("calendar")).toBe("06:00 – 22:00 · Monday");
    expect(say("calendar", { calendar: { dayStart: 480, dayEnd: 1440, weekStart: "sun" } })).toBe("08:00 – 24:00 · Sunday");
    expect(say("calendar", { calendar: { weekStart: "sat" } })).toBe("06:00 – 22:00 · Saturday");
    expect(say("calendar", {}, { timeFormat: "12h" })).toBe("6 AM – 10 PM · Monday");
  });

  test("categories counts the categories and the special days, with singular forms", () => {
    expect(say("categories", {}, { categoryCount: 6 })).toBe("6 categories · No special days");
    expect(say("ssh", {}, { sshHostCount: 0 })).toBe("No servers");
    expect(say("ssh", {}, { sshHostCount: 1 })).toBe("1 server");
    expect(say("ssh", {}, { sshHostCount: 3 })).toBe("3 servers");
    expect(say("plans", {}, { planCount: 0 })).toBe("No plans yet");
    expect(say("plans", {}, { planCount: 1 })).toBe("1 plan");
    expect(say("plans", {}, { planCount: 4 })).toBe("4 plans");
    expect(say("categories", {}, { categoryCount: 1, specialDayCount: 1 })).toBe("1 category · 1 special day");
    expect(say("categories", {}, { categoryCount: 0, specialDayCount: 12 })).toBe("0 categories · 12 special days");
  });

  test("plans counts the saved study plans, with singular and empty forms", () => {
    expect(say("plans", {}, { planCount: 0 })).toBe("No plans yet");
    expect(say("plans", {}, { planCount: 1 })).toBe("1 plan");
    expect(say("plans", {}, { planCount: 4 })).toBe("4 plans");
    expect(findPage("plans")?.id).toBe("plans");
    expect(rowHref("plans", inputs())).toBe("/plans");
  });

  test("notifications list quiet hours and the morning summary", () => {
    expect(say("notifications")).toBe("Standard reminders");
    expect(say("notifications", { notifications: { quietEnabled: true } })).toBe("Quiet 22:00 – 07:00");
    expect(say("notifications", { notifications: { summaryEnabled: true, summaryTime: "08:30" } })).toBe("Morning summary 08:30");
    expect(say("notifications", { notifications: { quietEnabled: true, summaryEnabled: true } })).toBe("Quiet 22:00 – 07:00 · Morning summary 08:00");
  });

  test("widget says whether titles show and names its pet", () => {
    expect(say("widget")).toBe("Titles shown · Gray cat · Strolling");
    expect(say("widget", { widget: { showTitles: false } })).toBe("Titles hidden · Gray cat · Strolling");
    expect(say("widget", { pet: { kind: "dog", walks: false } })).toBe("Titles shown · Dog · Resting");
    expect(say("widget", { pet: { kind: "off" } })).toBe("Titles shown · No pet");
  });

  test("backup has a fixed hint covering the archive and the recovery on the same page", () => {
    expect(say("backup")).toBe("Backup, archive and recovery");
  });

  test("updates show the merged status line or the version", () => {
    expect(say("updates")).toBe("Version 1.2.1");
    expect(say("updates", {}, { updateLine: "Version 1.3.0 is available" })).toBe("Version 1.3.0 is available");
  });

  test("about hints at privacy", () => {
    expect(say("about")).toBe("Your data stays with you");
  });
});

describe("cycle summary never shows dates", () => {
  const cycle = (state: MenuInputs["cycle"]) => say("cycle", {}, { cycle: state });

  test("off", () => {
    expect(cycle({ ready: true, enabled: false, lockEnabled: false })).toBe("Off");
    expect(cycle({ ready: true, enabled: false, lockEnabled: true })).toBe("Off");
  });

  test("on, with and without the lock", () => {
    expect(cycle({ ready: true, enabled: true, lockEnabled: false })).toBe("On");
    expect(cycle({ ready: true, enabled: true, lockEnabled: true })).toBe("On · Locked");
  });

  test("a state that is still loading says nothing about the tracker", () => {
    for (const lockEnabled of [true, false]) {
      for (const enabled of [true, false]) expect(cycle({ ready: false, enabled, lockEnabled })).toBe("Private tracker");
    }
  });

  test("no combination of inputs produces a digit", () => {
    for (const ready of [true, false]) for (const enabled of [true, false]) for (const lockEnabled of [true, false]) {
      for (const id of ["cycle", "cycle-tracking"] as const) {
        expect(say(id, {}, { cycle: { ready, enabled, lockEnabled } })).not.toMatch(/\d/);
      }
    }
  });

  test("cycle-tracking explains what the page is for", () => {
    expect(say("cycle-tracking")).toBe("Turn tracking off");
  });
});

describe("translations", () => {
  test("every title, group label and summary has a Vietnamese string", () => {
    const strictInputs = (patch: DeepPartial<Settings>, extra: Partial<MenuInputs> = {}) => inputs(patch, { t: strict, ...extra });
    const variants: Array<[DeepPartial<Settings>, Partial<MenuInputs>]> = [
      [{}, {}],
      [{ greeting: { showName: false, sloganStyle: "custom" } }, {}],
      [{ greeting: { sloganStyle: "off" } }, {}],
      [{ calendar: { weekStart: "sun" } }, {}],
      [{ calendar: { weekStart: "sat" } }, {}],
      [{ notifications: { quietEnabled: true, summaryEnabled: true } }, {}],
      [{ widget: { showTitles: false }, habits: { hints: false } }, {}],
      [{}, { categoryCount: 1 }],
      [{}, { cycle: { ready: true, enabled: true, lockEnabled: true } }],
      [{}, { cycle: { ready: true, enabled: true, lockEnabled: false } }],
      [{}, { cycle: { ready: false, enabled: false, lockEnabled: false } }],
      [{ accent: "ocean" }, { themePreference: "dark" }],
      [{ accent: "lagoon" }, { themePreference: "light" }],
      [{ accent: "sunset" }, {}],
    ];
    for (const [patch, extra] of variants) {
      const all = strictInputs(patch, extra);
      for (const row of MENU_ROWS) expect(() => summaryFor(row.id, all)).not.toThrow();
    }
    for (const row of MENU_ROWS) expect(extraTranslations[row.title]).toBeTruthy();
    for (const group of MENU_GROUPS) expect(extraTranslations[group.title]).toBeTruthy();
  });
});
