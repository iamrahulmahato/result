import { useSyncExternalStore } from "react";
import { DISCIPLINES, DISTRICTS, MASTERS_AGES, RUN_AGES } from "@/lib/catalog";
import { asSheetLists, type ListsStatus, type SheetLists } from "@/lib/lists";
import { cleanText, looksLikeFormula } from "@/lib/text";

/**
 * Dropdown lists for the results form. They come from the LIST tab of the
 * results sheet, sent with every refresh of the results. When the sheet can't
 * be read, a phone uses the last LIST tab it saw, then lists set on the phone
 * before the LIST tab existed, then the built-in lists. Results already saved
 * keep the names they were saved with.
 */

/** Which age-group list an event uses. */
export type AgeListId = "masters" | "run";

export type AgeOption = {
  label: string;
  /** Categories this age group is offered for. Missing means every category. */
  only?: string[];
};

export type AgeList = { id: AgeListId; name: string; ages: AgeOption[] };

export type EventOption = { id: string; name: string; ages: AgeListId };

export type FormOptions = {
  events: EventOption[];
  categories: string[];
  /** Always one list per AgeListId, in AGE_LIST_IDS order. */
  ageLists: AgeList[];
  districts: string[];
  officials: string[];
};

/** Longest entry each list accepts. Saved event names stay well under the server's 140 characters. */
export const LIMITS = { event: 60, category: 30, age: 20, district: 40, official: 60 } as const;

export const AGE_LIST_IDS: AgeListId[] = ["masters", "run"];

export const AGE_LIST_NAMES: Record<AgeListId, string> = {
  masters: "Masters",
  run: "Great Jharkhand Run",
};

/** The run has one list for both categories; groups only one category runs are limited to it. */
function defaultRunAges(): AgeOption[] {
  const men = RUN_AGES.Men;
  const women = RUN_AGES.Women;
  const labels = [...men, ...women.filter((label) => !men.includes(label))];
  return labels.map((label) => {
    const forMen = men.includes(label);
    const forWomen = women.includes(label);
    return forMen && forWomen ? { label } : { label, only: [forMen ? "Men" : "Women"] };
  });
}

/** The built-in championship lists from lib/catalog.ts, used when no LIST tab has been read. */
export const DEFAULT_OPTIONS: FormOptions = {
  events: DISCIPLINES.map((item) => ({ id: item.id, name: item.stored, ages: item.family })),
  categories: ["Men", "Women"],
  ageLists: [
    { id: "masters", name: AGE_LIST_NAMES.masters, ages: MASTERS_AGES.map((label) => ({ label })) },
    { id: "run", name: AGE_LIST_NAMES.run, ages: defaultRunAges() },
  ],
  districts: [...DISTRICTS],
  officials: [],
};

export function ageListFor(options: FormOptions, event: EventOption) {
  return options.ageLists.find((list) => list.id === event.ages) ?? options.ageLists[0];
}

/** Age groups offered for an event in one category, in list order. */
export function agesFor(options: FormOptions, event: EventOption, category: string) {
  return ageListFor(options, event)
    .ages.filter((age) => !age.only || age.only.includes(category))
    .map((age) => age.label);
}

/** "100m", "Men", "40–44" → "100m · Men 40–44": the Event value written to the sheet. */
export function formatEvent(eventName: string, category: string, age: string) {
  const detail = [category, age].filter(Boolean).join(" ");
  return detail ? `${eventName} · ${detail}` : eventName;
}

/* ---------- Cleaning stored data ---------- */

function cleanEntry(value: unknown, max: number) {
  const text = cleanText(value, max);
  return text && !looksLikeFormula(text) ? text : "";
}

/** Cleaned, de-duplicated strings (case-insensitive). Null when the value is not a list at all. */
function cleanStrings(value: unknown, max: number) {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const text = cleanEntry(item, max);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
  }
  return out;
}

function cleanEvents(value: unknown): EventOption[] {
  if (!Array.isArray(value)) return [];
  const names = new Set<string>();
  const ids = new Set<string>();
  const out: EventOption[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const name = cleanEntry(raw.name, LIMITS.event);
    if (!name || names.has(name.toLowerCase())) continue;
    let id = typeof raw.id === "string" ? raw.id.trim().slice(0, 40) : "";
    // Deterministic fallback, so a saved draft still finds the event after a reload.
    if (!id || ids.has(id)) id = `name:${name.toLowerCase()}`;
    while (ids.has(id)) id = `${id}+`;
    const ages = AGE_LIST_IDS.find((listId) => listId === raw.ages) ?? AGE_LIST_IDS[0];
    names.add(name.toLowerCase());
    ids.add(id);
    out.push({ id, name, ages });
  }
  return out;
}

function cleanAgeList(value: unknown, id: AgeListId, categories: string[]): AgeList {
  const stored = Array.isArray(value)
    ? (value.find((list) => list && typeof list === "object" && (list as { id?: unknown }).id === id) as
        | { ages?: unknown }
        | undefined)
    : undefined;
  const source = stored && Array.isArray(stored.ages)
    ? stored.ages
    : (DEFAULT_OPTIONS.ageLists.find((list) => list.id === id)?.ages ?? []);
  const seen = new Set<string>();
  const ages: AgeOption[] = [];
  for (const item of source) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const label = cleanEntry(raw.label, LIMITS.age);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    if (Array.isArray(raw.only)) {
      const only = raw.only.filter((name): name is string => typeof name === "string" && categories.includes(name));
      ages.push({ label, only: [...new Set(only)] });
    } else {
      ages.push({ label });
    }
  }
  return { id, name: AGE_LIST_NAMES[id], ages };
}

/**
 * Turns anything read from storage into a usable set of lists. Events,
 * categories and districts fall back to the defaults if they end up empty, so
 * the form always has something to offer.
 */
export function sanitizeOptions(input: unknown): FormOptions {
  const data = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const categories = cleanStrings(data.categories, LIMITS.category);
  const categoryList = categories?.length ? categories : DEFAULT_OPTIONS.categories;
  const events = cleanEvents(data.events);
  const districts = cleanStrings(data.districts, LIMITS.district);
  const officials = cleanStrings(data.officials, LIMITS.official);
  return {
    events: events.length ? events : DEFAULT_OPTIONS.events,
    categories: categoryList,
    ageLists: AGE_LIST_IDS.map((id) => cleanAgeList(data.ageLists, id, categoryList)),
    districts: districts?.length ? districts : DEFAULT_OPTIONS.districts,
    officials: officials ?? DEFAULT_OPTIONS.officials,
  };
}

/* ---------- Lists from the LIST tab ---------- */

const RUN_EVENT = /\b(run|road|marathon)\b/i;

/**
 * The form's lists from the LIST tab. A list the tab leaves empty keeps its
 * built-in one (Entered by may stay empty). Every event offers the tab's age
 * groups; with none in the tab, the built-in Masters and run age groups stay.
 */
export function optionsFromLists(lists: SheetLists): FormOptions {
  const ages = lists.ages.map((label) => ({ label }));
  return sanitizeOptions({
    events: lists.events.map((name) => ({
      // A built-in event keeps its ID, so the event chosen before still counts after a reload.
      id: DEFAULT_OPTIONS.events.find((event) => event.name.toLowerCase() === name.toLowerCase())?.id,
      name,
      // The run reads its age group from the road race entry in the bib lookup.
      ages: RUN_EVENT.test(name) ? "run" : "masters",
    })),
    categories: lists.categories,
    ageLists: ages.length ? AGE_LIST_IDS.map((id) => ({ id, ages })) : DEFAULT_OPTIONS.ageLists,
    districts: lists.districts,
    officials: lists.officials,
  });
}

/* ---------- Store ---------- */

/** Lists set on this phone on the Settings page before the LIST tab existed. */
const PHONE_KEY = "jma.options";
/** The last LIST tab this phone read, for when the sheet can't be reached. */
const SAVED_KEY = "jma.lists";

/** Where the lists in use come from. */
export type ListsSource = "sheet" | "saved" | "phone" | "defaults";
export type ListsInfo = { source: ListsSource; status: ListsStatus | null; readAt: number | null };

const listeners = new Set<() => void>();
/** The LIST tab from the latest refresh in this tab. */
let live: { key: string; options: FormOptions; readAt: number } | null = null;
let lastStatus: ListsStatus | null = null;
let savedCache: { raw: string | null; value: { options: FormOptions; readAt: number } | null } | null = null;
let phoneCache: { raw: string | null; value: FormOptions | null } | null = null;
let infoCache: ListsInfo | null = null;

function storageGet(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savedLists() {
  const raw = storageGet(SAVED_KEY);
  if (savedCache && savedCache.raw === raw) return savedCache.value;
  let value: { options: FormOptions; readAt: number } | null = null;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { readAt?: unknown; lists?: unknown };
      const lists = asSheetLists(parsed.lists);
      if (lists) value = { options: optionsFromLists(lists), readAt: typeof parsed.readAt === "number" ? parsed.readAt : 0 };
    } catch {
      value = null;
    }
  }
  savedCache = { raw, value };
  return value;
}

function phoneLists() {
  const raw = storageGet(PHONE_KEY);
  if (phoneCache && phoneCache.raw === raw) return phoneCache.value;
  let value: FormOptions | null = null;
  if (raw) {
    try {
      value = sanitizeOptions(JSON.parse(raw));
    } catch {
      value = null;
    }
  }
  phoneCache = { raw, value };
  return value;
}

function snapshot(): FormOptions {
  if (live) return live.options;
  return savedLists()?.options ?? phoneLists() ?? DEFAULT_OPTIONS;
}

function infoSnapshot(): ListsInfo {
  const saved = live ? null : savedLists();
  const source: ListsSource = live ? "sheet" : saved ? "saved" : phoneLists() ? "phone" : "defaults";
  const readAt = live ? live.readAt : (saved?.readAt ?? null);
  if (!infoCache || infoCache.source !== source || infoCache.status !== lastStatus || infoCache.readAt !== readAt) {
    infoCache = { source, status: lastStatus, readAt };
  }
  return infoCache;
}

const SERVER_INFO: ListsInfo = { source: "defaults", status: null, readAt: null };

function serverSnapshot() {
  return DEFAULT_OPTIONS;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab on this phone saved a newer copy.
  const onStorage = (event: StorageEvent) => {
    if (event.key === SAVED_KEY || event.key === PHONE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function notify() {
  listeners.forEach((listener) => listener());
}

const STATUSES: ListsStatus[] = ["sheet", "no-tab", "update-script", "not-connected"];

/**
 * Takes the lists from a refresh of the results. New lists replace the ones in
 * use straight away and are saved on the phone. No lists (the sheet couldn't
 * be read) keeps whatever is in use.
 */
export function applySheetLists(value: unknown, statusValue: unknown) {
  const status = STATUSES.find((item) => item === statusValue) ?? "not-connected";
  const lists = status === "sheet" ? asSheetLists(value) : null;
  let changed = status !== lastStatus;
  lastStatus = status;
  if (lists) {
    const key = JSON.stringify(lists);
    const readAt = Date.now();
    if (!live || live.key !== key) {
      live = { key, options: optionsFromLists(lists), readAt };
      try {
        window.localStorage.setItem(SAVED_KEY, JSON.stringify({ readAt, lists }));
      } catch {
        // Storage blocked: the lists still apply until the page closes.
      }
    } else {
      live = { ...live, readAt };
    }
    changed = true;
  }
  if (changed) notify();
}

/** Reads the LIST tab now, for pages that don't refresh the results (Settings, "Check the sheet again"). */
export async function refreshLists() {
  const response = await fetch("/api/results?lists=1", { cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as { lists?: unknown; listsStatus?: unknown };
  if (!response.ok) throw new Error("Could not reach the sheet.");
  applySheetLists(data.lists, data.listsStatus);
}

/** The lists in use. Components re-render when they change, in this tab or another one. */
export function useFormOptions() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

/** Where the lists in use come from, and when the LIST tab was last read. */
export function useListsInfo() {
  return useSyncExternalStore(subscribe, infoSnapshot, () => SERVER_INFO);
}
