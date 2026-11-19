import crypto from "crypto";
import { POINTS } from "@/lib/catalog";
import { savedScriptUrl, rememberScriptUrl } from "@/lib/connection";
import { appendLocal, clearLocal, readLocal } from "@/lib/local-store";
import { listsFromGrid, type ListsStatus, type SheetLists } from "@/lib/lists";
import { parsePointTable, type PointTable } from "@/lib/points";
import { sameResult, sameText } from "@/lib/standings";
import type { EntryInput, Mode, Result, TakenPlace } from "@/lib/types";

/**
 * Everything the page needs from the sheet: the results, the points for each
 * place, and the dropdown lists from the LIST tab (null when they couldn't be
 * read; listsStatus says why). scriptVersion is the Apps Script's API version,
 * null for scripts older than version 2 and for the other connections. From
 * version 3, a result may be saved without a district.
 */
export type SheetData = {
  results: Result[];
  points: PointTable;
  lists: SheetLists | null;
  listsStatus: ListsStatus;
  scriptVersion: number | null;
};

type ListsRead = Pick<SheetData, "lists" | "listsStatus">;

/** One read of the sheet. lists is left out when the LIST tab wasn't read. */
type SheetRead = { results: Result[]; points: PointTable; version: number | null; lists?: ListsRead };

/** What appendResult did: the saved row, or the row already there for the same athlete. */
export type SaveOutcome = { result: Result; duplicate: boolean };

const NO_LISTS = { lists: null, listsStatus: "not-connected", scriptVersion: null } as const;

const SHEET_ID = process.env.GOOGLE_SHEET_ID || "1Sn3g0cJP90ToVHRrmufkuRYNJlgw_XMIbFASMIDIZGo";
const TAB = "Results";
const HEADERS = [
  "Timestamp",
  "Event",
  "Position",
  "Athlete Name",
  "District",
  "Bib Number",
  "Points",
  "Entered By",
];

const HEADER_FIELDS: Record<string, keyof RowCells> = {
  timestamp: "timestamp",
  event: "event",
  position: "position",
  "athlete name": "athleteName",
  district: "district",
  "bib number": "bib",
  bib: "bib",
  points: "points",
  "entered by": "enteredBy",
};

type RowCells = {
  timestamp: unknown;
  event: unknown;
  position: unknown;
  athleteName: unknown;
  district: unknown;
  bib: unknown;
  points: unknown;
  enteredBy: unknown;
};

type TokenCache = { token: string; exp: number };

let tokenCache: TokenCache | null = null;
let sheetReady: Promise<void> | null = null;

/**
 * The last read of the results, shared by every phone this server answers.
 * startedAt is when that read began, so an older read that finishes late
 * never replaces a newer one.
 */
let resultsCache: { at: number; startedAt: number; results: Result[]; points: PointTable; version: number | null } | null =
  null;
/** The last read of the LIST tab. */
let listsCache: ({ at: number } & ListsRead) | null = null;
/** A read on its way, joined by requests that need nothing more than it brings. */
let reading: { lists: boolean; promise: Promise<void> } | null = null;
/**
 * Rows this server saved in the last minute, for reads that began before the
 * save landed. key is the phone's key for that save, sent again with every
 * retry of it.
 */
let written: { at: number; result: Result; key: string }[] = [];

/** Phones refresh every 15 to 20 seconds; within this, they share one read. */
const READ_TTL_MS = 10_000;
/** A page load or "Check the sheet again" reads the LIST tab again when this copy is older. */
const LISTS_FRESH_MS = 10_000;
/** The place check trusts the shared read for this long. */
const CHECK_FRESH_MS = 60_000;
const WRITTEN_MS = 60_000;
const SCRIPT_TIMEOUT_MS = 25_000;

export function connectionMode(): Mode {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
    return "service-account";
  }
  if (savedScriptUrl()) return "apps-script";
  if (process.env.VERCEL) return "unconfigured";
  return "local";
}

export async function connectAppsScript(rawUrl: string) {
  const url = cleanScriptUrl(rawUrl);
  await callScript(undefined, url);
  const waiting = await readLocal();
  const already = (await readViaScript(url)).results;
  for (const row of waiting) {
    const sent = already.some(
      (item) =>
        item.athleteName === row.athleteName &&
        item.event === row.event &&
        item.position === row.position &&
        item.bib === row.bib,
    );
    if (sent) continue;
    await callScript(
      {
        action: "append",
        timestamp: row.timestamp,
        event: row.event,
        position: String(row.position),
        athleteName: row.athleteName,
        district: row.district,
        bib: row.bib,
        points: String(row.points),
        enteredBy: row.enteredBy,
      },
      url,
    );
  }
  rememberScriptUrl(url);
  await clearLocal();
  resultsCache = null;
  listsCache = null;
  written = [];
  const startedAt = Date.now();
  const data = await readViaScript(url, true);
  store(data, startedAt);
  return { results: data.results, pushed: waiting.length };
}

function cleanScriptUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new SheetError("That is not a web app link.", 400);
  }
  if (url.protocol !== "https:" || url.hostname !== "script.google.com") {
    throw new SheetError("Paste the Apps Script link from Deploy → Web app.", 400);
  }
  if (!url.pathname.includes("/macros/s/") || !url.pathname.endsWith("/exec")) {
    throw new SheetError("Use the link that ends in /exec. The /dev link will not work for the site.", 400);
  }
  return `${url.origin}${url.pathname}`;
}

/**
 * Points per place come from the sheet's Config tab through Apps Script. The
 * preview and the service-account connection use 5, 3 and 1.
 *
 * Every phone this server answers shares one read for up to 10 seconds. The
 * LIST tab is read only when `lists` is asked for (page load, every few
 * minutes, "Check the sheet again"), and again only if the last copy is older
 * than 10 seconds.
 */
export async function readSheet(options: { lists?: boolean } = {}): Promise<SheetData> {
  const mode = connectionMode();
  if (mode === "local") return { results: await readLocal(), points: { ...POINTS }, ...NO_LISTS };
  if (mode === "unconfigured") return { results: [], points: { ...POINTS }, ...NO_LISTS };
  const now = Date.now();
  const needLists = Boolean(options.lists) && (!listsCache || now - listsCache.at >= LISTS_FRESH_MS);
  const needResults = !resultsCache || now - resultsCache.at >= READ_TTL_MS;
  if (needLists || needResults) await refresh(mode, needLists);
  const cache = resultsCache;
  if (!cache) throw new SheetError("Could not reach Google Sheets.", 502);
  return {
    results: cache.results,
    points: cache.points,
    lists: listsCache?.lists ?? null,
    listsStatus: listsCache?.listsStatus ?? "not-connected",
    scriptVersion: cache.version,
  };
}

function refresh(mode: Mode, withLists: boolean) {
  if (reading && (reading.lists || !withLists)) return reading.promise;
  const startedAt = Date.now();
  const job = (mode === "apps-script" ? readViaScript(undefined, withLists) : readViaService(withLists)).then((data) =>
    store(data, startedAt),
  );
  const entry = { lists: withLists, promise: job };
  reading = entry;
  const clear = () => {
    if (reading === entry) reading = null;
  };
  job.then(clear, clear);
  return job;
}

async function readViaService(withLists: boolean): Promise<SheetRead> {
  const [results, lists] = await Promise.all([readViaApi(), withLists ? readListsViaApi() : undefined]);
  return { results, points: { ...POINTS }, version: null, lists };
}

/** Keeps a read for the phones. Rows saved while it was on its way stay in, even if the read missed them. */
function store(data: SheetRead, startedAt: number) {
  const now = Date.now();
  written = written.filter((item) => now - item.at < WRITTEN_MS);
  if (!resultsCache || startedAt >= resultsCache.startedAt) {
    const late = written
      .filter((item) => item.at >= startedAt && !data.results.some((row) => sameResult(row, item.result)))
      .map((item) => item.result);
    resultsCache = { at: now, startedAt, results: [...data.results, ...late], points: data.points, version: data.version };
  }
  if (data.lists) listsCache = { at: now, ...data.lists };
}

/** A row this server just saved: other phones see it on their next refresh, before the next read. */
function remember(result: Result, key: string) {
  const now = Date.now();
  written = [...written.filter((item) => now - item.at < WRITTEN_MS), { at: now, result, key }];
  if (resultsCache && !resultsCache.results.some((row) => row.id === result.id || sameResult(row, result))) {
    resultsCache = { ...resultsCache, results: [...resultsCache.results, result] };
  }
}

/** A save to a place someone else already has in this event. Nothing was written. */
export class TakenError extends Error {
  taken: TakenPlace;
  constructor(taken: TakenPlace) {
    super(`That place in this event is already saved for ${taken.athleteName}.`);
    this.name = "TakenError";
    this.taken = taken;
  }
}

function takenFrom(row: Result): TakenPlace {
  return { athleteName: row.athleteName, district: row.district, enteredBy: row.enteredBy, timestamp: row.timestamp };
}

function asTaken(value: unknown): TakenPlace | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const athleteName = text(raw.athleteName);
  if (!athleteName) return null;
  return { athleteName, district: text(raw.district), enteredBy: text(raw.enteredBy), timestamp: text(raw.timestamp) };
}

/** Rows for this event and place: the same athlete and district, or the first someone else. */
function placeClash(rows: Result[], entry: EntryInput) {
  let other: Result | null = null;
  for (const row of rows) {
    if (row.position !== entry.position || !sameText(row.event, entry.event)) continue;
    if (sameResult(row, entry)) return { same: row, other: null };
    other ??= row;
  }
  return { same: null as Result | null, other };
}

/**
 * Saves one result. Before writing, it checks the place: the same athlete
 * again comes back as a duplicate and writes nothing (a phone retrying a
 * save), and someone else already in the place throws TakenError unless
 * entry.allowTaken. The check uses what this server last read and saved; with
 * Apps Script, the script checks the sheet itself, inside its lock, so two
 * phones saving at the same moment are caught too. Nothing is read back after
 * the save.
 */
export async function appendResult(entry: EntryInput): Promise<SaveOutcome> {
  const mode = connectionMode();
  if (mode === "unconfigured") {
    throw new SheetError(
      "Google Sheets is not connected on this deployment. Add the script URL or a service account, then redeploy.",
      503,
    );
  }

  const timestamp = istStamp();
  const base = {
    timestamp,
    event: entry.event,
    position: entry.position,
    athleteName: entry.athleteName,
    district: entry.district,
    bib: entry.bib,
    points: POINTS[entry.position],
    enteredBy: entry.enteredBy,
  };

  if (mode === "local") {
    const existing = await readLocal();
    const clash = placeClash(existing, entry);
    if (clash.same) return { result: clash.same, duplicate: true };
    if (clash.other && !entry.allowTaken) throw new TakenError(takenFrom(clash.other));
    const sheetRow = existing.length + 1;
    return { result: await appendLocal({ ...base, id: `local-${timestamp}`, sheetRow }), duplicate: false };
  }

  // A retry of a save this server already wrote: the phone sends the same key
  // with every try of one save. A new save of the same result (for one deleted
  // from the sheet a moment ago) has a new key and is written.
  const now = Date.now();
  const repeat = entry.saveKey
    ? written.find((item) => item.key === entry.saveKey && now - item.at < WRITTEN_MS)
    : undefined;
  if (repeat) return { result: repeat.result, duplicate: true };
  const cache = resultsCache && now - resultsCache.at < CHECK_FRESH_MS ? resultsCache : null;
  if (cache && !entry.allowTaken) {
    const clash = placeClash(cache.results, entry);
    if (clash.other && !clash.same) throw new TakenError(takenFrom(clash.other));
  }
  const points = cache?.points[entry.position] ?? POINTS[entry.position];

  if (mode === "apps-script") {
    // Scripts before version 2 don't check the sheet themselves. When this
    // server already has the same result, read the sheet once: if it is still
    // there, this is a second save of it (two phones, one finisher); if it was
    // deleted, it is written again.
    if (cache && (cache.version ?? 0) < 2 && placeClash(cache.results, entry).same) {
      const startedAt = Date.now();
      const fresh = await readViaScript(undefined, false);
      store(fresh, startedAt);
      const still = placeClash(fresh.results, entry).same;
      if (still) return { result: still, duplicate: true };
    }
    const reply = await scriptRequest({
      action: "append",
      timestamp,
      event: entry.event,
      position: String(entry.position),
      athleteName: entry.athleteName,
      district: entry.district,
      bib: entry.bib,
      points: String(points),
      enteredBy: entry.enteredBy,
      check: "1",
      allowTaken: entry.allowTaken ? "1" : "",
    });
    if (reply.ok === false) {
      const taken = asTaken(reply.taken);
      if (taken) throw new TakenError(taken);
      // Scripts before version 3 need a district. Trying again won't help.
      if (!entry.district && /incomplete/i.test(reply.error ?? "")) {
        throw new SheetError("Choose a district. Saving without one needs the updated Apps Script.", 400);
      }
      throw new SheetError(reply.error || "Apps Script rejected the entry.", 502);
    }
    // Scripts before version 2 don't say which row they wrote.
    const row = Number(reply.row);
    const sheetRow = Number.isInteger(row) && row > 1 ? row : null;
    const result: Result = {
      ...base,
      points,
      id: sheetRow ? `row-${sheetRow}` : `script-${timestamp}-${crypto.randomUUID().slice(0, 8)}`,
      sheetRow: sheetRow ?? nextSheetRow(),
    };
    if (reply.duplicate === true) {
      // The sheet already has this athlete in this place: that row is the result.
      const known = cache?.results.find((item) => item.sheetRow === sheetRow && sameResult(item, entry));
      return { result: known ?? result, duplicate: true };
    }
    remember(result, entry.saveKey ?? "");
    return { result, duplicate: false };
  }

  const range = await appendViaApi([
    timestamp,
    entry.event,
    entry.position,
    entry.athleteName,
    entry.district,
    entry.bib,
    points,
    entry.enteredBy,
  ]);
  const sheetRow = rowNumberFromRange(range);
  const result: Result = { ...base, points, id: `row-${sheetRow}`, sheetRow };
  remember(result, entry.saveKey ?? "");
  return { result, duplicate: false };
}

/** A guess at the row an older script wrote, for ordering until the next read. */
function nextSheetRow() {
  const rows = resultsCache?.results ?? [];
  return rows.reduce((top, row) => Math.max(top, row.sheetRow), 1) + 1;
}

class SheetError extends Error {
  status: number;
  raw: string;
  constructor(message: string, status = 502, raw = "") {
    super(message);
    this.name = "SheetError";
    this.status = status;
    this.raw = raw;
  }
}

export function errorStatus(error: unknown) {
  return error instanceof SheetError ? error.status : 502;
}

export function errorMessage(error: unknown) {
  if (error instanceof SheetError) return error.message;
  if (error instanceof Error && error.message) return friendlySheetMessage(error.message);
  return "Could not reach Google Sheets.";
}

function privateKey() {
  let key = (process.env.GOOGLE_PRIVATE_KEY || "").trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, "\n");
}

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function getAccessToken() {
  const now = Date.now();
  if (tokenCache && tokenCache.exp > now + 60_000) return tokenCache.token;

  const issued = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(
    JSON.stringify({
      iss: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: "https://oauth2.googleapis.com/token",
      iat: issued,
      exp: issued + 3600,
    }),
  );
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  let signature = "";
  try {
    signature = signer.sign(privateKey()).toString("base64url");
  } catch {
    throw new SheetError("The service account key could not be read. Check GOOGLE_PRIVATE_KEY.", 500);
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const payload = (await response.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !payload.access_token) {
    throw new SheetError("Google rejected the service account. Check the email and private key.", 500);
  }
  tokenCache = {
    token: payload.access_token,
    exp: now + (payload.expires_in ?? 3600) * 1000,
  };
  return payload.access_token;
}

async function sheets(path: string, init?: RequestInit) {
  const token = await getAccessToken();
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await response.text();
  if (!response.ok) {
    const status = response.status === 403 || response.status === 404 ? response.status : 502;
    throw new SheetError(friendlySheetMessage(text), status, text);
  }
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function friendlySheetMessage(raw: string) {
  const text = raw.toLowerCase();
  if (text.includes("permission") || text.includes("forbidden") || text.includes("403")) {
    return "The sheet is not shared with the service account. Share it as Editor, then try again.";
  }
  if (text.includes("not found") || text.includes("404")) {
    return "That spreadsheet could not be found. Check GOOGLE_SHEET_ID.";
  }
  if (text.includes("unable to parse range") || text.includes("results")) {
    return "The Results tab could not be opened.";
  }
  return "Could not reach Google Sheets.";
}

function ensureSheet() {
  if (!sheetReady) {
    sheetReady = setupSheet().catch((error) => {
      sheetReady = null;
      throw error;
    });
  }
  return sheetReady;
}

async function setupSheet() {
  const meta = (await sheets("?fields=sheets.properties.title")) as {
    sheets?: { properties?: { title?: string } }[];
  };
  const titles = (meta.sheets ?? []).map((sheet) => sheet.properties?.title);
  if (!titles.includes(TAB)) {
    try {
      await sheets(":batchUpdate", {
        method: "POST",
        body: JSON.stringify({
          requests: [{ addSheet: { properties: { title: TAB } } }],
        }),
      });
    } catch (error) {
      const raw = error instanceof SheetError ? error.raw : "";
      if (!/already exists/i.test(raw)) throw error;
    }
  }

  const header = (await sheets(`/values/${encodeURIComponent(`${TAB}!A1:H1`)}?valueRenderOption=UNFORMATTED_VALUE`)) as {
    values?: unknown[][];
  };
  const first = header.values?.[0]?.[0];
  if (first == null || first === "") {
    await sheets(`/values/${encodeURIComponent(`${TAB}!A1:H1`)}?valueInputOption=RAW`, {
      method: "PUT",
      body: JSON.stringify({ values: [HEADERS] }),
    });
  }
}

async function readViaApi() {
  await ensureSheet();
  const payload = (await sheets(
    `/values/${encodeURIComponent(`${TAB}!A1:H`)}?valueRenderOption=UNFORMATTED_VALUE`,
  )) as { values?: unknown[][] };
  return parseGrid(payload.values ?? []);
}

async function appendViaApi(row: unknown[]) {
  await ensureSheet();
  const payload = (await sheets(
    `/values/${encodeURIComponent(`${TAB}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: "POST",
      body: JSON.stringify({ values: [row] }),
    },
  )) as { updates?: { updatedRange?: string } };
  return payload.updates?.updatedRange ?? "";
}

function rowNumberFromRange(range: string) {
  const match = range.match(/![A-Z]+(\d+)/);
  return match ? Number(match[1]) : Date.now();
}

type ScriptReply = {
  ok?: boolean;
  error?: string;
  version?: unknown;
  results?: unknown;
  points?: unknown;
  lists?: unknown;
  row?: unknown;
  duplicate?: unknown;
  taken?: unknown;
};

/** Calls the script. A reply with ok: false is an error. */
async function callScript(params?: Record<string, string>, baseOverride?: string) {
  const payload = await scriptRequest(params, baseOverride);
  if (payload.ok === false) throw new SheetError(payload.error || "Apps Script rejected the entry.", 502);
  return payload;
}

/** Calls the script and returns its reply, ok: false included, so a save can read why it was refused. */
async function scriptRequest(params?: Record<string, string>, baseOverride?: string): Promise<ScriptReply> {
  const base = baseOverride || savedScriptUrl();
  if (!base) throw new SheetError("GOOGLE_APPS_SCRIPT_URL is missing.", 500);

  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new SheetError("GOOGLE_APPS_SCRIPT_URL is not a valid link.", 500);
  }
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value) url.searchParams.set(key, value);
    }
  }
  if (process.env.SHEETS_WEBHOOK_SECRET) {
    url.searchParams.set("secret", process.env.SHEETS_WEBHOOK_SECRET);
  }

  const response = await fetch(url, {
    method: "GET",
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(SCRIPT_TIMEOUT_MS),
  });
  const text = await response.text();
  if (text.trim().startsWith("<")) {
    throw new SheetError(
      "Apps Script returned a web page. Redeploy the web app with access set to Anyone, and use the /exec URL.",
      502,
    );
  }
  let payload: ScriptReply = {};
  try {
    payload = JSON.parse(text) as ScriptReply;
  } catch {
    throw new SheetError("Apps Script did not return result data.", 502);
  }
  if (!response.ok) {
    throw new SheetError(payload.error || "Apps Script rejected the entry.", 502);
  }
  return payload;
}

/** Results and points, and the LIST tab when withLists (lists=0 asks the script to skip it). */
async function readViaScript(baseOverride?: string, withLists = true): Promise<SheetRead> {
  const payload = await callScript(withLists ? undefined : { lists: "0" }, baseOverride);
  // Scripts deployed before the Config tab was used send no points table.
  // They also send 0 for an empty Points cell, so 0 means "not set" there.
  const legacy = payload.points === undefined;
  const points = parsePointTable(payload.points);
  const rows = Array.isArray(payload.results) ? payload.results : [];
  const results = rows
    .map((row, index) => normalizeScriptRow(row, index + 2, points, legacy))
    .filter((row): row is Result => row !== null);
  const version = typeof payload.version === "number" && Number.isFinite(payload.version) ? payload.version : null;
  // Scripts before version 2 send the LIST tab even with lists=0; keeping it costs nothing.
  const sentLists = Object.prototype.hasOwnProperty.call(payload, "lists");
  return { results, points, version, lists: withLists || sentLists ? scriptLists(payload) : undefined };
}

/** The LIST tab from a script reply. A script deployed before LIST support sends no "lists" key at all. */
function scriptLists(payload: { lists?: unknown }): ListsRead {
  if (!Object.prototype.hasOwnProperty.call(payload, "lists")) return { lists: null, listsStatus: "update-script" };
  if (payload.lists === null) return { lists: null, listsStatus: "no-tab" };
  const lists = listsFromGrid(payload.lists);
  return lists ? { lists, listsStatus: "sheet" } : { lists: null, listsStatus: "no-tab" };
}

/** The LIST tab through the Sheets API (service account). A missing tab isn't an error for the results. */
async function readListsViaApi(): Promise<ListsRead> {
  try {
    const payload = (await sheets(`/values/${encodeURIComponent("LIST!A1:J1000")}?valueRenderOption=FORMATTED_VALUE`)) as {
      values?: unknown[][];
    };
    const lists = listsFromGrid(payload.values ?? []);
    return lists ? { lists, listsStatus: "sheet" } : { lists: null, listsStatus: "no-tab" };
  } catch {
    return { lists: null, listsStatus: "no-tab" };
  }
}

function normalizeScriptRow(value: unknown, fallbackRow: number, table: PointTable, legacy: boolean): Result | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const fromSheet = Number(row.sheetRow);
  const sheetRow = Number.isFinite(fromSheet) && fromSheet > 0 ? fromSheet : fallbackRow;
  return cellsToResult(
    {
      timestamp: row.timestamp,
      event: row.event,
      position: row.position,
      athleteName: row.athleteName,
      district: row.district,
      bib: row.bib,
      points: legacy && row.points === 0 ? null : row.points,
      enteredBy: row.enteredBy,
    },
    sheetRow,
    table,
  );
}

function parseGrid(values: unknown[][]): Result[] {
  if (!values.length) return [];
  const header = (values[0] ?? []).map((cell) => String(cell ?? "").trim().toLowerCase());
  const mapped = headerIndex(header);
  const start = mapped ? 1 : 0;
  const results: Result[] = [];

  for (let index = start; index < values.length; index += 1) {
    const line = values[index] ?? [];
    const cells: RowCells = mapped
      ? {
          timestamp: line[mapped.timestamp ?? -1],
          event: line[mapped.event ?? -1],
          position: line[mapped.position ?? -1],
          athleteName: line[mapped.athleteName ?? -1],
          district: line[mapped.district ?? -1],
          bib: line[mapped.bib ?? -1],
          points: line[mapped.points ?? -1],
          enteredBy: line[mapped.enteredBy ?? -1],
        }
      : {
          timestamp: line[0],
          event: line[1],
          position: line[2],
          athleteName: line[3],
          district: line[4],
          bib: line[5],
          points: line[6],
          enteredBy: line[7],
        };
    const result = cellsToResult(cells, index + 1);
    if (result) results.push(result);
  }
  return results;
}

function headerIndex(header: string[]) {
  const index: Partial<Record<keyof RowCells, number>> = {};
  header.forEach((cell, cellIndex) => {
    const field = HEADER_FIELDS[cell];
    if (field) index[field] = cellIndex;
  });
  if (index.event == null || index.athleteName == null || index.district == null) return null;
  return index;
}

function cellsToResult(cells: RowCells, sheetRow: number, table: PointTable = POINTS): Result | null {
  const event = text(cells.event);
  const athleteName = text(cells.athleteName);
  const district = text(cells.district);
  const position = Number(String(cells.position).replace(/[^0-9]/g, ""));
  // District may be empty: such a result counts for no district.
  if (!event || !athleteName) return null;
  if (position !== 1 && position !== 2 && position !== 3) return null;
  const place = position as 1 | 2 | 3;
  // The Points cell as the sheet has it, 0 included. Empty or not a number:
  // the points for that place.
  const recorded = cells.points == null || cells.points === "" ? Number.NaN : Number(cells.points);
  const points = Number.isFinite(recorded) ? recorded : table[place];
  return {
    id: `row-${sheetRow}`,
    sheetRow,
    timestamp: asTimestamp(cells.timestamp),
    event,
    position: place,
    athleteName,
    district,
    bib: text(cells.bib),
    points,
    enteredBy: text(cells.enteredBy),
  };
}

function text(value: unknown) {
  if (value == null) return "";
  return String(value).trim();
}

function istStamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${pick("year")}-${pick("month")}-${pick("day")}T${pick("hour")}:${pick("minute")}:${pick("second")}+05:30`;
}

function asTimestamp(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number" && value > 20_000 && value < 80_000) {
    return new Date(Math.round((value - 25569) * 86400 * 1000)).toISOString();
  }
  return text(value);
}
