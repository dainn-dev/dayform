import { normalizeText, normalizeWithMap } from "./search";
import { BUILTIN_EXPENSE_CATEGORIES } from "./expenses";

/** Built-in category examples; ids are fixed data, names are translated by the UI. */
export const EXPENSE_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  food: ["an", "com", "pho", "bun", "banh mi", "ca phe", "cafe", "coffee", "lunch", "dinner", "breakfast", "food", "do an", "an uong", "di cho", "grocery shopping"],
  transport: ["xang", "grab", "taxi", "xe om", "bus", "di lai", "transport", "parking", "gui xe"],
  home: ["tien nha", "rent", "dien", "nuoc", "internet", "home", "gas bill"],
  shopping: ["mua sam", "shopping", "quanao", "laptop"],
  health: ["thuoc", "bac si", "benh vien", "health", "medicine", "kham"],
  fun: ["xem phim", "giai tri", "du lich", "game", "fun", "entertainment"],
};

const NORMALIZED = Object.entries(EXPENSE_KEYWORDS).map(([category, words]) => [category, words.map(normalizeText)] as const);

export function matchExpenseCategory(text: string): { id: string; start: number; end: number } | null {
  const normalized = normalizeText(text);
  for (const [category, words] of NORMALIZED) {
    for (const word of words) {
      const foldedWords = word.split(" ");
      const expression = foldedWords.map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
      const match = new RegExp(`(?:^|\\s)(${expression})(?=\\s|$)`, "u").exec(normalized);
      if (match?.index === undefined) continue;
      const start = match.index + (match[0].startsWith(" ") ? 1 : 0);
      const map = normalizeWithMap(text);
      const tokenStart = match.index + (match[0].startsWith(" ") ? 1 : 0);
      const originalStart = map.starts[tokenStart];
      const originalEnd = map.ends[tokenStart + match[1].length - 1];
      if (originalStart !== undefined && originalEnd !== undefined) return { id: category, start: originalStart, end: originalEnd };
    }
  }
  return null;
}

export function categoryFromExpenseText(text: string): string | null {
  return matchExpenseCategory(text)?.id ?? null;
}

export function parseExpenseTag(text: string, categories: readonly { id: string; name: string }[]): { id: string; start: number; end: number } | null {
  const match = /#([\p{L}\p{N}_-]+)/u.exec(text);
  if (!match || match.index === undefined) return null;
  const tag = normalizeText(match[1]);
  const category = categories.find(item => normalizeText(item.id) === tag || normalizeText(item.name) === tag);
  const builtin = BUILTIN_EXPENSE_CATEGORIES.find(id => normalizeText(id) === tag);
  const id = category?.id ?? builtin;
  return id ? { id, start: match.index, end: match.index + match[0].length } : null;
}
