import crypto from "crypto";
import { POINTS } from "@/lib/catalog";
import { savedScriptUrl, rememberScriptUrl } from "@/lib/connection";
import { appendLocal, clearLocal, readLocal } from "@/lib/local-store";
import { listsFromGrid, type ListsStatus, type SheetLists } from "@/lib/lists";
import { parsePointTable, type PointTable } from "@/lib/points";
import type { EntryInput, Mode, Result } from "@/lib/types";

/**
 * Everything the page needs from the sheet: the results, the points for each
 * place, and the dropdown lists from the LIST tab (null when they couldn't be
 * read; listsStatus says why).
 */
export type SheetData = {
  results: Result[];
  points: PointTable;
  lists: SheetLists | null;
  listsStatus: ListsStatus;
};

const NO_LISTS = { lists: null, listsStatus: "not-connected" } as const;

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
let readCache: { at: number; data: SheetData } | null = null;

const READ_TTL_MS = 8000;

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
  readCache = null;
  const data = await readViaScript(url);
  readCache = { at: Date.now(), data };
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
 */
export async function readSheet(): Promise<SheetData> {
  const mode = connectionMode();
  if (mode === "local") return { results: await readLocal(), points: { ...POINTS }, ...NO_LISTS };
  if (mode === "unconfigured") return { results: [], points: { ...POINTS }, ...NO_LISTS };
  if (readCache && Date.now() - readCache.at < READ_TTL_MS) return readCache.data;
  let data: SheetData;
  if (mode === "apps-script") data = await readViaScript();
  else {
    const [results, lists] = await Promise.all([readViaApi(), readListsViaApi()]);
    data = { results, points: { ...POINTS }, ...lists };
  }
  readCache = { at: Date.now(), data };
  return data;
}

export async function appendResult(entry: EntryInput): Promise<Result> {
  const mode = connectionMode();
  if (mode === "unconfigured") {
    throw new SheetError(
      "Google Sheets is not connected on this deployment. Add the script URL or a service account, then redeploy.",
      503,
    );
  }

  const timestamp = istStamp();
  const points = POINTS[entry.position];
  const base = {
    timestamp,
    event: entry.event,
    position: entry.position,
    athleteName: entry.athleteName,
    district: entry.district,
    bib: entry.bib,
    points,
    enteredBy: entry.enteredBy,
  };

  if (mode === "local") {
    const existing = await readLocal();
    const sheetRow = existing.length + 1;
    return appendLocal({ ...base, id: `local-${timestamp}`, sheetRow });
  }

  if (mode === "apps-script") {
    await callScript({
      action: "append",
      timestamp,
      event: entry.event,
      position: String(entry.position),
      athleteName: entry.athleteName,
      district: entry.district,
      bib: entry.bib,
      points: String(points),
      enteredBy: entry.enteredBy,
    });
    const data = await readViaScript();
    readCache = { at: Date.now(), data };
    const rows = data.results;
    const exact = rows.filter(
      (row) => row.timestamp === timestamp && row.athleteName === entry.athleteName && row.event === entry.event,
    );
    const loose = rows.filter(
      (row) => row.athleteName === entry.athleteName && row.event === entry.event && row.position === entry.position,
    );
    return (
      exact.at(-1) ??
      loose.at(-1) ?? {
        ...base,
        points: data.points[entry.position],
        id: `script-${timestamp}`,
        sheetRow: rows.length + 1,
      }
    );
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
  readCache = null;
  const sheetRow = rowNumberFromRange(range);
  return { ...base, id: `row-${sheetRow}`, sheetRow };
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

async function callScript(params?: Record<string, string>, baseOverride?: string) {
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

  const response = await fetch(url, { method: "GET", redirect: "follow", cache: "no-store" });
  const text = await response.text();
  if (text.trim().startsWith("<")) {
    throw new SheetError(
      "Apps Script returned a web page. Redeploy the web app with access set to Anyone, and use the /exec URL.",
      502,
    );
  }
  let payload: { ok?: boolean; error?: string; results?: unknown; points?: unknown; lists?: unknown } = {};
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new SheetError("Apps Script did not return result data.", 502);
  }
  if (!response.ok || payload.ok === false) {
    throw new SheetError(payload.error || "Apps Script rejected the entry.", 502);
  }
  return payload;
}

async function readViaScript(baseOverride?: string): Promise<SheetData> {
  const payload = await callScript(undefined, baseOverride);
  // Scripts deployed before the Config tab was used send no points table.
  // They also send 0 for an empty Points cell, so 0 means "not set" there.
  const legacy = payload.points === undefined;
  const points = parsePointTable(payload.points);
  const rows = Array.isArray(payload.results) ? payload.results : [];
  const results = rows
    .map((row, index) => normalizeScriptRow(row, index + 2, points, legacy))
    .filter((row): row is Result => row !== null);
  return { results, points, ...scriptLists(payload) };
}

/** The LIST tab from a script reply. A script deployed before LIST support sends no "lists" key at all. */
function scriptLists(payload: { lists?: unknown }): Pick<SheetData, "lists" | "listsStatus"> {
  if (!Object.prototype.hasOwnProperty.call(payload, "lists")) return { lists: null, listsStatus: "update-script" };
  if (payload.lists === null) return { lists: null, listsStatus: "no-tab" };
  const lists = listsFromGrid(payload.lists);
  return lists ? { lists, listsStatus: "sheet" } : { lists: null, listsStatus: "no-tab" };
}

/** The LIST tab through the Sheets API (service account). A missing tab isn't an error for the results. */
async function readListsViaApi(): Promise<Pick<SheetData, "lists" | "listsStatus">> {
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
  if (!event || !athleteName || !district) return null;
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
