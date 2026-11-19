import { bandLabel, genderFromText, parseBand } from "@/lib/match";
import { cleanText } from "@/lib/text";
import type { Gender, RegisteredAthlete } from "@/lib/types";

/**
 * Bib lookup: the participant list is a Google Sheet that the site reads but
 * never writes. It is read through Google's public CSV link, so the sheet has
 * to be shared as "Anyone with the link" → Viewer. No credentials are needed.
 *
 * PARTICIPANTS_SHEET_ID (the sheet ID or its whole link) and PARTICIPANTS_TAB
 * choose the sheet and the tab. PARTICIPANTS_SHEET_ID=off turns the lookup off.
 */

/** The participant list used when PARTICIPANTS_SHEET_ID isn't set. */
const DEFAULT_SHEET_ID = "1awC5aKiiCmHy2ldpZ1XkQRlSO0mGZYNvUCZT4gXxIvE";
const DEFAULT_TAB = "Master";

/** A downloaded list is used for this long before it is read again. */
const FRESH_MS = 5 * 60_000;
/** A bib that isn't found reads the list again if the copy is older than this. */
const RECHECK_MS = 60_000;
/** After a failed download, the last good copy is used without retrying for this long. */
const RETRY_MS = 30_000;
const TIMEOUT_MS = 10_000;
const MAX_EVENTS = 12;

export type ParticipantSource =
  | { status: "off" }
  | { status: "invalid" }
  | { status: "on"; id: string; tab: string };

export function participantSource(): ParticipantSource {
  const raw = (process.env.PARTICIPANTS_SHEET_ID ?? "").trim();
  if (/^(off|none|no|false|disabled?)$/i.test(raw)) return { status: "off" };
  const id = raw ? sheetIdFrom(raw) : DEFAULT_SHEET_ID;
  if (!id) return { status: "invalid" };
  return { status: "on", id, tab: (process.env.PARTICIPANTS_TAB ?? "").trim() || DEFAULT_TAB };
}

/** The ID from a sheet link, or the value itself when it already is an ID. */
export function sheetIdFrom(value: string) {
  const fromLink = value.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (fromLink) return fromLink[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(value) ? value : "";
}

export class LookupError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "LookupError";
    this.status = status;
  }
}

/** Splits CSV text into rows of cells. Handles quotes, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

type EventColumn = { index: number; gender: Gender | null; road: boolean };
export type Columns = {
  bib: number;
  name: number;
  district: number;
  gender: number;
  age: number;
  events: EventColumn[];
};

const heading = (cell: string) => cell.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Finds the heading row (within the first ten) and the columns by their
 * headings, so the order of columns doesn't matter: one with "bib", one with
 * "name", and optionally "district", "gender", "age" and any with "event".
 * Of several age columns, one headed like "Age as on…" or "Age group" wins. An event
 * heading with "men" or "women" tells the gender when the Gender cell is
 * empty; one with "road" or "run" holds one road race entry per cell.
 */
export function findColumns(rows: string[][]): { header: number; columns: Columns } | null {
  for (let row = 0; row < Math.min(rows.length, 10); row += 1) {
    const cells = rows[row].map(heading);
    const bib = cells.findIndex((cell) => /\bbib/.test(cell));
    const exactName = cells.indexOf("name");
    const name =
      exactName !== -1
        ? exactName
        : cells.findIndex(
            (cell) =>
              /\bname\b/.test(cell) && !/\b(father|mother|husband|guardian|team|club|coach|event|unique|bib)\b/.test(cell),
          );
    if (bib === -1 || name === -1) continue;
    const events = cells.flatMap((cell, index): EventColumn[] => {
      if (!/\bevents?\b/.test(cell)) return [];
      const gender: Gender | null = /\b(women|woman|female|ladies|girls)\b/.test(cell)
        ? "Women"
        : /\b(men|man|male|boys|gents)\b/.test(cell)
          ? "Men"
          : null;
      return [{ index, gender, road: /\b(road|run|marathon)\b/.test(cell) }];
    });
    const ages = cells.flatMap((cell, index) => (/\bage\b/.test(cell) && !/\bevents?\b/.test(cell) ? [index] : []));
    const age = ages.find((index) => /\b(as on|as of|group|category|band|class)\b/.test(cells[index])) ?? ages[0] ?? -1;
    return {
      header: row,
      columns: {
        bib,
        name,
        district: cells.findIndex((cell) => /\b(district|dist)\b/.test(cell)),
        gender: cells.findIndex((cell) => /\b(gender|sex)\b/.test(cell)),
        age,
        events,
      },
    };
  }
  return null;
}

/** "1042", " 1042 ", "1042.0" and "01042" are the same bib; letters ignore case. */
export function bibKey(value: unknown) {
  let text = String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (/^\d+\.0+$/.test(text)) text = text.replace(/\.0+$/, "");
  if (/^\d+$/.test(text)) text = text.replace(/^0+(?=\d)/, "");
  return text;
}

/** Cells that mean "nothing here". */
const EMPTY = /^(n\/?a|nil|none|null|nan|-+|\.+|0|select|not applicable|not available)$/i;

function cellText(line: string[], index: number, max: number) {
  if (index < 0) return "";
  // A line break inside a cell separates words; cleanText would drop it without a space.
  const text = cleanText(String(line[index] ?? "").replace(/[\r\n\t]+/g, " "), max);
  return EMPTY.test(text) ? "" : text;
}

/** "100 M" → "100m", "3 Km Walk" → "3 km Walk", "Shotput" → "Shot Put", "Discuss" → "Discus Throw". */
export function tidyEvent(raw: string) {
  const value = cleanText(raw, 60)
    .replace(/^(\d+(?:\.\d+)?)\s*(?:m|mtrs?|meters?|metres?)\b\.?/i, "$1m")
    .replace(/^(\d+(?:\.\d+)?)\s*km\b/i, "$1 km");
  const key = value.toLowerCase().replace(/[^a-z]/g, "");
  if (key === "shotput") return "Shot Put";
  if (key === "discus" || key === "discuss" || key === "discusthrow" || key === "discussthrow") return "Discus Throw";
  if (key === "javelin" || key === "javelinthrow") return "Javelin Throw";
  return value;
}

/** "40 to 49 years; 5km" → "Run 5 km · 40–49". A cell in another shape is shown as written. */
export function roadEvent(raw: string) {
  const value = cleanText(raw, 60);
  const km = value.match(/(\d+(?:\.\d+)?)\s*km/i)?.[1];
  if (!km) return value;
  const band = value.match(/(\d+)\s*(?:to|-|–)\s*(\d+)/i);
  const plus = value.match(/(\d+)\s*\+/);
  const ages = band ? `${band[1]}–${band[2]}` : plus ? `${plus[1]}+` : "";
  return ages ? `Run ${km} km · ${ages}` : `Run ${km} km`;
}

function unique(items: string[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.toLowerCase();
    if (!item || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function toAthlete(line: string[], columns: Columns): RegisteredAthlete {
  const genderText = cellText(line, columns.gender, 20);
  const filled = columns.events.flatMap((column) =>
    cellText(line, column.index, 300) ? [{ column, raw: String(line[column.index] ?? "") }] : [],
  );
  let gender = genderFromText(genderText);
  if (!gender) {
    // No usable Gender cell: the events columns that are filled may say.
    const tagged = new Set(filled.map((item) => item.column.gender).filter((value): value is Gender => value !== null));
    if (tagged.size === 1) gender = [...tagged][0];
  }
  const events: string[] = [];
  // Events from every filled column, even one meant for the other gender, so a
  // registration typed into the wrong column still shows.
  for (const { column, raw } of filled) {
    // A road race cell is one entry ("40 to 49 years; 5km"); other cells list events.
    if (column.road) events.push(roadEvent(raw.replace(/[\r\n\t]+/g, " ")));
    else events.push(...raw.split(/[;,|\r\n]+/).map(tidyEvent).filter((item) => item && !EMPTY.test(item)));
  }
  const band = parseBand(cellText(line, columns.age, 30));
  return {
    bib: cleanText(line[columns.bib] ?? "", 20),
    name: cellText(line, columns.name, 80),
    district: cellText(line, columns.district, 60),
    gender,
    genderText,
    age: band ? bandLabel(band) : "",
    events: unique(events).slice(0, MAX_EVENTS),
  };
}

const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "");

/**
 * Athletes by bib. One bib can belong to several athletes (in the participant
 * list a man and a woman often share a number); the same athlete listed twice
 * is merged into one entry.
 */
export function buildIndex(text: string, tab = DEFAULT_TAB) {
  const rows = parseCsv(text);
  const found = findColumns(rows);
  if (!found) throw new LookupError(`The “${tab}” tab of the participant sheet has no Bib and Name columns.`);
  const byBib = new Map<string, RegisteredAthlete[]>();
  let athletes = 0;
  for (const line of rows.slice(found.header + 1)) {
    const key = bibKey(line[found.columns.bib]);
    if (!key) continue;
    const athlete = toAthlete(line, found.columns);
    if (!athlete.name && !athlete.district && !athlete.genderText && !athlete.events.length) continue;
    const list = byBib.get(key) ?? [];
    const same = list.find((other) => nameKey(other.name) === nameKey(athlete.name) && other.gender === athlete.gender);
    if (same) {
      same.events = unique([...same.events, ...athlete.events]).slice(0, MAX_EVENTS);
      same.district ||= athlete.district;
      same.genderText ||= athlete.genderText;
      same.age ||= athlete.age;
    } else {
      list.push(athlete);
      athletes += 1;
    }
    byBib.set(key, list);
  }
  return { byBib, athletes };
}

async function download(id: string, tab: string) {
  // Google returns the first tab if no tab has this name; the heading check then catches a wrong tab.
  const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}`;
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await response.text();
  } catch {
    throw new LookupError("Couldn't reach Google Sheets for the participant list.");
  }
  if (response.status === 404) throw new LookupError("The participant sheet wasn't found. Check PARTICIPANTS_SHEET_ID.");
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.includes("csv") || text.trimStart().startsWith("<")) {
    throw new LookupError("The participant sheet can't be opened. Share it as “Anyone with the link” → Viewer.");
  }
  return text;
}

type Index = { at: number; source: string; byBib: Map<string, RegisteredAthlete[]> };

let cache: Index | null = null;
let failedAt = 0;
let pending: { source: string; promise: Promise<Index> } | null = null;

async function readIndex(id: string, tab: string, maxAge: number): Promise<Index> {
  const source = `${id}|${tab}`;
  const last = cache?.source === source ? cache : null;
  if (last && Date.now() - last.at < maxAge) return last;
  if (last && Date.now() - failedAt < RETRY_MS) return last;
  if (!pending || pending.source !== source) {
    const promise = download(id, tab).then((text) => {
      const index: Index = { at: Date.now(), source, byBib: buildIndex(text, tab).byBib };
      cache = index;
      return index;
    });
    const job = { source, promise };
    pending = job;
    const done = () => {
      if (pending === job) pending = null;
    };
    promise.then(done, () => {
      failedAt = Date.now();
      done();
    });
  }
  try {
    return await pending.promise;
  } catch (error) {
    // Google can't be reached or the sheet changed: keep using the last good copy.
    if (last) return last;
    throw error;
  }
}

/**
 * Reads the participant list now if this server's copy is missing or older
 * than 5 minutes, so the first bib lookup after a page load doesn't wait for
 * the download. Returns whether a copy is ready.
 */
export async function warmParticipants() {
  const source = participantSource();
  if (source.status !== "on") return false;
  try {
    await readIndex(source.id, source.tab, FRESH_MS);
    return true;
  } catch {
    return false;
  }
}

/** Everyone listed with this bib, usually one athlete. */
export async function findAthletes(bib: string): Promise<RegisteredAthlete[]> {
  const source = participantSource();
  if (source.status === "off") throw new LookupError("Bib lookup is turned off.", 404);
  if (source.status === "invalid") throw new LookupError("PARTICIPANTS_SHEET_ID isn't a sheet ID or a sheet link.", 500);
  const key = bibKey(bib);
  if (!key) return [];
  let index = await readIndex(source.id, source.tab, FRESH_MS);
  // Someone may have just been added to the list.
  if (!index.byBib.has(key) && Date.now() - index.at > RECHECK_MS) {
    index = await readIndex(source.id, source.tab, RECHECK_MS);
  }
  return index.byBib.get(key) ?? [];
}
