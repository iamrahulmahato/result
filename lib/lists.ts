import { cleanText, looksLikeFormula } from "@/lib/text";

/**
 * The form's dropdowns as the LIST tab of the results sheet gives them:
 * Events (A), Age Groups (B), Districts (C), Entered By (D), Categories (E).
 * Shared by the server, which reads the tab, and the phones, which use it.
 */
export type SheetLists = {
  events: string[];
  ages: string[];
  districts: string[];
  officials: string[];
  categories: string[];
};

/**
 * Where the lists came from, as the server reports it:
 * - "sheet": the LIST tab was read.
 * - "no-tab": the spreadsheet has no LIST tab.
 * - "update-script": the deployed Apps Script is older than the LIST tab support.
 * - "not-connected": preview, or Google Sheets isn't connected or couldn't be read.
 */
export type ListsStatus = "sheet" | "no-tab" | "update-script" | "not-connected";

export type ListKey = keyof SheetLists;

export const LIST_KEYS: ListKey[] = ["events", "ages", "districts", "officials", "categories"];

/** Which list a LIST tab heading names, or null. */
function listFor(heading: string): ListKey | null {
  const text = heading.toLowerCase();
  if (/\bevents?\b/.test(text)) return "events";
  if (/\bages?\b/.test(text)) return "ages";
  if (/\bdistricts?\b/.test(text)) return "districts";
  if (/\b(entered|officials?|staff|recorders?)\b/.test(text)) return "officials";
  if (/\b(categor\w*|genders?|sex|divisions?)\b/.test(text)) return "categories";
  return null;
}

/** A cell with no letter or number, such as "..." or "?", holds a place in the tab and isn't an option. */
const HAS_LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;

/** "30-34", "30 to 34 years" → "30–34" and "60 +" → "60+", the way saved results write them. */
export function tidyAge(value: string) {
  const range = value.match(/^(\d{1,3})\s*(?:-|–|—|to)\s*(\d{1,3})(?:\s*(?:years?|yrs?))?$/i);
  if (range) return `${range[1]}–${range[2]}`;
  const open = value.match(/^(\d{1,3})\s*\+(?:\s*(?:years?|yrs?))?$/i);
  return open ? `${open[1]}+` : value;
}

/**
 * Reads the LIST tab grid. Row 1 holds the headings and is skipped. Columns
 * are found by heading ("Events", "Age Groups", "Districts", "Entered By",
 * "Categories"); a list whose heading isn't found uses its usual column, A to E.
 * Empty cells, placeholders like "...", cells that look like formulas and
 * repeats are left out.
 */
export function listsFromGrid(grid: unknown): SheetLists | null {
  if (!Array.isArray(grid)) return null;
  const rows = grid.filter(Array.isArray).map((row) => (row as unknown[]).map((cell) => String(cell ?? "")));
  const lists: SheetLists = { events: [], ages: [], districts: [], officials: [], categories: [] };
  if (!rows.length) return lists;

  const column: Partial<Record<ListKey, number>> = {};
  const claimed = new Set<number>();
  rows[0].forEach((heading, index) => {
    const key = listFor(heading);
    if (key && column[key] === undefined) {
      column[key] = index;
      claimed.add(index);
    }
  });
  LIST_KEYS.forEach((key, index) => {
    if (column[key] === undefined && !claimed.has(index)) column[key] = index;
  });

  for (const key of LIST_KEYS) {
    const index = column[key];
    if (index === undefined) continue;
    const seen = new Set<string>();
    for (const row of rows.slice(1)) {
      let value = cleanText((row[index] ?? "").replace(/[\r\n\t]+/g, " "), 80);
      if (key === "ages") value = tidyAge(value);
      if (!value || !HAS_LETTER_OR_NUMBER.test(value) || looksLikeFormula(value) || seen.has(value.toLowerCase())) continue;
      seen.add(value.toLowerCase());
      lists[key].push(value);
      if (lists[key].length >= 300) break;
    }
  }
  return lists;
}

/** Lists from somewhere less trusted (the network, a saved copy), or null if they don't have the right shape. */
export function asSheetLists(value: unknown): SheetLists | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const lists = {} as SheetLists;
  for (const key of LIST_KEYS) {
    const items = raw[key];
    if (!Array.isArray(items)) return null;
    lists[key] = items.filter((item): item is string => typeof item === "string");
  }
  return lists;
}
