import type { FinanceTransactionQuery } from "./finance-query";

export type FilterSummaryItem = { kind: "text" | "type" | "category" | "dates" | "sort"; value: string };

function monthRange(month: string): { from: string; to: string } {
  const year = Number(month.slice(0, 4)); const monthNumber = Number(month.slice(5, 7));
  const last = new Date(year, monthNumber, 0).getDate();
  return { from: `${month.slice(0, 7)}-01`, to: `${month.slice(0, 7)}-${String(last).padStart(2, "0")}` };
}

/** What differs from the plain month view, in a fixed order, so the compact header can say what is filtered. */
export function filterSummary(query: FinanceTransactionQuery, month: string): FilterSummaryItem[] {
  const items: FilterSummaryItem[] = [];
  const text = query.text.trim();
  if (text !== "") items.push({ kind: "text", value: text });
  if (query.type !== null) items.push({ kind: "type", value: query.type });
  if (query.categoryId !== null) items.push({ kind: "category", value: query.categoryId });
  const range = monthRange(month);
  if (query.from !== range.from || query.to !== range.to) items.push({ kind: "dates", value: `${query.from ?? "…"} — ${query.to ?? "…"}` });
  if (query.sort !== "date-newest") items.push({ kind: "sort", value: query.sort });
  return items;
}

export function activeFilterCount(query: FinanceTransactionQuery, month: string): number {
  return filterSummary(query, month).length;
}
