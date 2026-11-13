import { useSyncExternalStore } from "react";
import { DISCIPLINES, DISTRICTS, MASTERS_AGES, RUN_AGES } from "@/lib/catalog";
import { cleanText, looksLikeFormula } from "@/lib/text";

/**
 * Dropdown lists for the results form. They are edited on the Settings page
 * and kept in this browser's localStorage, so each phone has its own copy.
 * Results already saved keep the names they were saved with.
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

/** The championship lists from lib/catalog.ts. "Reset all lists" returns to these. */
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

export function newEventId() {
  return `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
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

/* ---------- Store ---------- */

const STORAGE_KEY = "jma.options";
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: FormOptions } | null = null;

function readRaw() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function snapshot(): FormOptions {
  const raw = readRaw();
  if (cache && cache.raw === raw) return cache.value;
  let value = DEFAULT_OPTIONS;
  if (raw) {
    try {
      value = sanitizeOptions(JSON.parse(raw));
    } catch {
      value = DEFAULT_OPTIONS;
    }
  }
  cache = { raw, value };
  return value;
}

function serverSnapshot() {
  return DEFAULT_OPTIONS;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab on this phone changed the lists.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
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

/** Saves the lists on this device. Returns false if the browser would not store them. */
export function saveOptions(next: FormOptions) {
  const value = sanitizeOptions(next);
  const raw = JSON.stringify({ version: 1, ...value });
  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    return false;
  }
  cache = { raw, value };
  notify();
  return true;
}

export function resetOptions() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    return false;
  }
  cache = null;
  notify();
  return true;
}

/** The current lists. Components re-render when they change, in this tab or another one. */
export function useFormOptions() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
