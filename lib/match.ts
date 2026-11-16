import type { EventOption } from "@/lib/form-options";
import type { Gender, RegisteredAthlete } from "@/lib/types";

/**
 * Matching what people wrote in the participant list to the form's lists.
 * District spellings vary a lot ("East singhbum", "EAST - SINGHBHUM",
 * "Purvi singhbum", "Saraikela kharswan"), so a district matches by its usual
 * name, other names and nearby towns, small spelling slips, and a loose
 * "East/West + Singhbhum" rule. Pure functions: the phone runs them against
 * its own lists from Settings.
 */

/** Words that say nothing about which district: "Ranchi District, Jharkhand". */
const FILLER = new Set(["district", "dist", "distt", "jharkhand", "jh", "state", "india", "city", "the", "of"]);

/** Other names and main towns, by the key of the district's usual name. */
const OTHER_NAMES: Record<string, string[]> = {
  eastsinghbhum: [
    "purbisinghbhum",
    "purvisinghbhum",
    "purbasinghbhum",
    "esinghbhum",
    "jamshedpur",
    "tatanagar",
    "jadugoda",
    "ghatshila",
  ],
  westsinghbhum: [
    "pashchimisinghbhum",
    "paschimisinghbhum",
    "pashchimsinghbhum",
    "paschimsinghbhum",
    "wsinghbhum",
    "chaibasa",
  ],
  seraikelakharsawan: ["saraikelakharsawan", "seraikela", "saraikela", "kharsawan", "adityapur"],
  hazaribagh: ["hazaribag"],
  palamu: ["palamau", "daltonganj", "medininagar"],
  sahibganj: ["sahebganj"],
  koderma: ["kodarma", "jhumritelaiya"],
  pakur: ["pakaur"],
  deoghar: ["devghar"],
  bokaro: ["chas"],
};

const USUAL_NAME = new Map<string, string>();
for (const [key, names] of Object.entries(OTHER_NAMES)) for (const name of names) USUAL_NAME.set(name, key);

export type DistrictMatch =
  /** Nothing written. */
  | { status: "missing" }
  /** `exact` is false when the list's spelling differs by more than case, spaces and punctuation. */
  | { status: "matched"; value: string; exact: boolean }
  /** Written, but not recognisable as one district in the list. */
  | { status: "unmatched" };

function words(text: string) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !FILLER.has(word));
}

function keyOf(text: string) {
  return words(text).join("");
}

/** Every way of writing this district that counts as an exact match. */
function keysFor(name: string) {
  const key = keyOf(name);
  const usual = USUAL_NAME.get(key) ?? key;
  return new Set([key, usual, ...(OTHER_NAMES[usual] ?? [])].filter(Boolean));
}

/** Runs of neighbouring words, joined, longest first: "east singhbhum jamshedpur" → "eastsinghbhumjamshedpur", "eastsinghbhum", …, "jamshedpur". */
function spansOf(list: string[]) {
  const count = Math.min(list.length, 8);
  const spans: string[] = [];
  for (let size = count; size >= 1; size -= 1) {
    for (let start = 0; start + size <= count; start += 1) spans.push(list.slice(start, start + size).join(""));
  }
  return spans;
}

/** Slips allowed when comparing with a name of this length. */
function allowance(key: string) {
  if (key.length >= 8) return 2;
  if (key.length >= 5) return 1;
  return 0;
}

/**
 * Edits (add, remove or change a letter, or swap two neighbours) that turn
 * `a` into `b`. Stops counting once it is past `cap` and returns cap + 1.
 */
export function editDistance(a: string, b: string, cap = Number.POSITIVE_INFINITY) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let lowest = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
      current[j] = value;
      lowest = Math.min(lowest, value);
    }
    if (lowest > cap) return cap + 1;
    before = previous;
    previous = current;
  }
  return previous[b.length];
}

const EAST = ["east", "purbi", "purvi", "purba", "poorvi"];
const WEST = ["west", "pashchim", "pashchimi", "paschim", "paschimi"];

/** "Eist singham", "East simbhum": a side word plus a word within three slips of Singhbhum. */
function singhbhumSide(list: string[]) {
  const singh = list.some((word) => word.length >= 6 && editDistance(word, "singhbhum", 3) <= 3);
  if (!singh) return null;
  const near = (word: string, names: string[]) => names.some((name) => editDistance(word, name, 1) <= 1);
  const east = list.some((word) => word === "e" || near(word, EAST));
  const west = list.some((word) => word === "w" || near(word, WEST));
  if (east === west) return null;
  return east ? "eastsinghbhum" : "westsinghbhum";
}

/** Finds the district in `list` that `written` means. */
export function matchDistrict(written: string, list: string[]): DistrictMatch {
  const parts = words(written);
  if (!parts.length) return written.trim() ? { status: "unmatched" } : { status: "missing" };
  const entries = list.map((name) => ({ name, keys: keysFor(name) }));
  const spans = spansOf(parts);
  const whole = parts.join("");
  const matched = (value: string): DistrictMatch => ({ status: "matched", value, exact: keyOf(value) === whole });

  // 1. Usual name, other name or town, anywhere in what was written.
  const exact = new Set<string>();
  for (const span of spans) for (const entry of entries) if (entry.keys.has(span)) exact.add(entry.name);
  // Two different districts named ("Ranchi Road, Ramgarh"): leave it to the official.
  if (exact.size > 1) return { status: "unmatched" };
  if (exact.size === 1) return matched([...exact][0]);

  // 2. A small spelling slip. Only a single closest district counts.
  let best = Number.POSITIVE_INFINITY;
  let closest = new Set<string>();
  for (const span of spans) {
    for (const entry of entries) {
      for (const key of entry.keys) {
        const limit = allowance(key);
        if (!limit) continue;
        const distance = editDistance(span, key, limit);
        if (distance > limit) continue;
        if (distance < best) {
          best = distance;
          closest = new Set([entry.name]);
        } else if (distance === best) closest.add(entry.name);
      }
    }
  }
  if (closest.size === 1) return matched([...closest][0]);

  // 3. East or West Singhbhum, written loosely. Also settles an East/West tie
  // from step 2 ("Singhbhum East"). Any other tie stays unmatched.
  const side = singhbhumSide(parts);
  const entry = side ? entries.find((item) => item.keys.has(side)) : undefined;
  return entry ? matched(entry.name) : { status: "unmatched" };
}

const GENDER_WORDS: Record<Gender, string[]> = {
  Men: ["men", "man", "male", "m", "mens", "gents", "gent", "boys", "boy"],
  Women: ["women", "woman", "female", "f", "womens", "ladies", "lady", "girls", "girl"],
};

const squash = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");

/** "Male", "F", "Women's" → Men or Women. Anything else → null. */
export function genderFromText(text: string): Gender | null {
  const word = squash(text);
  if (!word) return null;
  if (GENDER_WORDS.Men.includes(word)) return "Men";
  if (GENDER_WORDS.Women.includes(word)) return "Women";
  return null;
}

/** The form category for a gender, found by name (Men, Male, Gents…). Null when none fits. */
export function categoryForGender(gender: Gender | null, categories: string[]) {
  if (!gender) return null;
  return categories.find((name) => GENDER_WORDS[gender].includes(squash(name))) ?? null;
}

/** An age group as numbers: 40–44 is { lo: 40, hi: 44 }, 60+ is { lo: 60, hi: Infinity }. */
export type Band = { lo: number; hi: number };

/**
 * "40-44", "40 to 49 years", "40–49", "60+", "60 and above" → a band. A plain
 * age ("42", "42 years") is a band of one year. Anything else → null.
 */
export function parseBand(text: string): Band | null {
  const value = text.toLowerCase();
  const range = value.match(/(\d{1,3})\s*(?:-|–|—|to)\s*(\d{1,3})/);
  if (range) {
    const lo = Number(range[1]);
    const hi = Number(range[2]);
    return lo <= hi ? { lo, hi } : null;
  }
  const open = value.match(/(\d{1,3})\s*(?:\+|plus\b|and above|& above|above|or more|and over)/);
  if (open) return { lo: Number(open[1]), hi: Number.POSITIVE_INFINITY };
  const exact = value.match(/^\s*(\d{1,3})\s*(?:years?|yrs?)?\s*$/);
  return exact ? { lo: Number(exact[1]), hi: Number(exact[1]) } : null;
}

/** A band written the way the form's age groups are: "40–44", "60+", or "42" for one age. */
export function bandLabel(band: Band) {
  if (band.hi === Number.POSITIVE_INFINITY) return `${band.lo}+`;
  return band.lo === band.hi ? `${band.lo}` : `${band.lo}–${band.hi}`;
}

/**
 * The age group in `labels` for a registered band: the same band, or else the
 * only one that contains it (35–39 → 30–39 for the run, 85+ → 80+). Null when
 * none or several fit.
 */
export function ageGroupFor(band: Band | null, labels: string[]) {
  if (!band) return null;
  const parsed = labels.map((label) => ({ label, band: parseBand(label) }));
  const same = parsed.find((item) => item.band && item.band.lo === band.lo && item.band.hi === band.hi);
  if (same) return same.label;
  const holding = parsed.filter((item) => item.band && item.band.lo <= band.lo && band.hi <= item.band.hi);
  return holding.length === 1 ? holding[0].label : null;
}

/**
 * What an event is, ignoring how it's written: "100 M" and "100m" → "100m",
 * "1 km Walk" and "1 km Race Walk" → "walk1km", "Run 5 km · 40–49" and
 * "Great Jharkhand Run · 5 km" → "run5km".
 */
export function eventKey(text: string) {
  const value = text.toLowerCase().replace(/(\d+(?:\.\d+)?)\s*(?:metres?|meters?|mtrs?)\b/g, "$1m");
  const distance = value.match(/(\d+(?:\.\d+)?)\s*(km|k|m)\b/);
  const length = distance ? `${distance[1]}${distance[2] === "k" ? "km" : distance[2]}` : "";
  if (/\bwalk/.test(value)) return `walk${length}`;
  if (/\b(run|road|marathon)\b/.test(value)) return `run${length}`;
  return value.replace(/·.*$/, "").replace(/[^a-z0-9]/g, "");
}

/** The form event that a registered event stands for, or null. */
export function eventFor(label: string, events: EventOption[]) {
  const key = eventKey(label);
  return key ? (events.find((event) => eventKey(event.name) === key) ?? null) : null;
}

/**
 * The athlete's registered age group for this event. A run entry carries its
 * own ("Run 5 km · 40–49"); otherwise it's the age group column.
 */
export function registeredBand(athlete: RegisteredAthlete, event: EventOption) {
  if (event.ages === "run") {
    const key = eventKey(event.name);
    for (const label of athlete.events) {
      const [name, ...rest] = label.split("·");
      const band = rest.length ? parseBand(rest.join(" ")) : null;
      if (band && eventKey(name) === key) return band;
    }
  }
  return parseBand(athlete.age);
}

/** The form events an athlete is registered for, in the order the list gives them. */
export function registeredEvents(athlete: RegisteredAthlete, events: EventOption[]) {
  const found: EventOption[] = [];
  for (const label of athlete.events) {
    const event = eventFor(label, events);
    if (event && !found.includes(event)) found.push(event);
  }
  return found;
}
