"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowClockwiseIcon, GearSixIcon, IconContext } from "@phosphor-icons/react";
import { BRAND, BrandMark } from "@/components/Brand";
import { EntryForm } from "@/components/EntryForm";
import { Leaderboard } from "@/components/Leaderboard";
import { ResultsList } from "@/components/ResultsList";
import { SectionNav } from "@/components/SectionNav";
import { SheetConnect } from "@/components/SheetConnect";
import { Callout, ICON_DEFAULTS } from "@/components/ui";
import { POINTS } from "@/lib/catalog";
import { applySheetLists } from "@/lib/form-options";
import { parsePointTable, sameTable, type PointTable } from "@/lib/points";
import { newestFirst, sameResult, standings } from "@/lib/standings";
import type { EntryInput, Mode, Result } from "@/lib/types";
import { useOutbox, type OutboxItem, type ShownRow } from "@/lib/use-outbox";

/** Each phone refreshes the results every 15 to 20 seconds, at its own moment, so they don't all ask at once. */
const POLL_MS = 15_000;
const POLL_SPREAD_MS = 5_000;
/** Coming back to the page refreshes straight away, unless it just did. */
const VISIBLE_GAP_MS = 5_000;
/** The form's dropdowns (the LIST tab) come with the first refresh and then every 5 minutes. */
const LISTS_EVERY_MS = 5 * 60_000;
/** A row this phone saved shows until the server's list has it, for this long at most. */
const KEEP_SAVED_MS = 2 * 60_000;

/** A row the sheet confirmed for this phone, until the server's list has it. key is the save's outbox key. */
type Confirmed = { row: Result; key: string; at: number };

export function ResultsDesk() {
  const [serverRows, setServerRows] = useState<Result[]>([]);
  const [confirmed, setConfirmed] = useState<Confirmed[]>([]);
  // Points for 1st, 2nd and 3rd, from the sheet's Config tab when connected.
  const [points, setPoints] = useState<PointTable>(POINTS);
  const [mode, setMode] = useState<Mode | null>(null);
  const [ready, setReady] = useState(false);
  const [pinRequired, setPinRequired] = useState(false);
  // Bib lookup is on unless the server says PARTICIPANTS_SHEET_ID=off.
  const [bibLookup, setBibLookup] = useState(true);
  // The Apps Script's version: from 3 it takes a result without a district.
  const [scriptVersion, setScriptVersion] = useState<number | null>(null);
  const [updatedAt, setUpdatedAt] = useState("");
  const [link, setLink] = useState<"live" | "local" | "down">("live");
  const [banner, setBanner] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [seenKey, setSeenKey] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const generation = useRef(0);
  const listsAt = useRef(0);
  const lastLoad = useRef(0);
  const warmed = useRef(false);
  /** Server row id → the save it came from on this phone, so a confirmed row doesn't animate in twice. */
  const origin = useRef(new Map<string, string>());

  const outbox = useOutbox({
    onSaved: (item, result) => {
      setConfirmed((current) => [...current.filter((entry) => entry.row.id !== result.id), { row: result, key: item.key, at: Date.now() }]);
    },
  });
  const { reconcile } = outbox;

  const rows = useMemo(() => {
    const kept = confirmed
      .filter((entry) => !serverRows.some((row) => row.id === entry.row.id || sameResult(row, entry.row)))
      .map((entry): ShownRow => entry.row);
    const unsent = outbox.items.map((item) => outboxRow(item, points));
    return newestFirst<ShownRow>([...unsent, ...kept, ...serverRows]);
  }, [serverRows, confirmed, outbox.items, points]);
  /** Rows that count: saved, or on their way. Saves that failed or found the place taken don't. */
  const counted = useMemo(() => rows.filter((row) => !row.pending || row.pending.status === "sending"), [rows]);

  // Rows that arrived since the last render get a short entrance. A save keeps one identity from tap to sheet.
  const identity = (row: ShownRow) => {
    if (row.pending) return `save:${row.pending.key}`;
    const key = confirmed.find((entry) => entry.row.id === row.id)?.key ?? origin.current.get(row.id);
    return key ? `save:${key}` : row.id;
  };
  const idKey = rows.map(identity).join("\n");
  if (idKey !== seenKey) {
    const previous = seenKey;
    setSeenKey(idKey);
    if (armed && previous !== null) {
      const known = new Set(previous.split("\n").filter(Boolean));
      const arrived = new Set(rows.filter((row) => !known.has(identity(row))).map((row) => row.id));
      if (arrived.size) setFresh(arrived);
    }
  }

  const load = useCallback(async () => {
    const stamp = generation.current;
    const withLists = Date.now() - listsAt.current >= LISTS_EVERY_MS;
    lastLoad.current = Date.now();
    try {
      const response = await fetch(withLists ? "/api/results?lists=1" : "/api/results", { cache: "no-store" });
      const data = (await response.json()) as {
        ok?: boolean;
        mode?: Mode;
        pinRequired?: boolean;
        bibLookup?: boolean;
        updatedAt?: string;
        points?: unknown;
        lists?: unknown;
        listsStatus?: unknown;
        scriptVersion?: unknown;
        results?: Result[];
        error?: string;
      };
      if (stamp !== generation.current) return false;
      if (!response.ok) {
        setLink("down");
        setBanner(data.error || "Could not refresh results.");
        setReady(true);
        return false;
      }
      const server = newestFirst(data.results ?? []);
      setServerRows(server);
      setConfirmed((current) => {
        const now = Date.now();
        return current.filter((entry) => {
          const match = server.find((row) => row.id === entry.row.id || sameResult(row, entry.row));
          if (match) origin.current.set(match.id, entry.key);
          return !match && now - entry.at < KEEP_SAVED_MS;
        });
      });
      // Saves that reached the sheet after all, or were sent before a reload.
      reconcile(server);
      const table = parsePointTable(data.points);
      setPoints((current) => (sameTable(current, table) ? current : table));
      setMode(data.mode ?? null);
      setPinRequired(Boolean(data.pinRequired));
      setBibLookup(data.bibLookup !== false);
      setScriptVersion(typeof data.scriptVersion === "number" ? data.scriptVersion : null);
      if (withLists && data.listsStatus !== undefined) {
        // The form's dropdowns from the LIST tab.
        applySheetLists(data.lists, data.listsStatus);
        listsAt.current = Date.now();
      }
      setUpdatedAt(data.updatedAt ?? new Date().toISOString());
      setLink(data.mode === "local" ? "local" : "live");
      setBanner("");
      setReady(true);
      if (!warmed.current && data.bibLookup !== false) {
        // Has the server read the participant list now, so the first Find is quick.
        warmed.current = true;
        void fetch("/api/participants?warm=1", { cache: "no-store" })
          .then((response) => response.text())
          .catch(() => {});
      }
      return true;
    } catch {
      if (stamp !== generation.current) return false;
      setLink("down");
      setBanner("Could not refresh results.");
      setReady(true);
      return false;
    }
  }, [reconcile]);

  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!stopped && !document.hidden) timer = window.setTimeout(tick, POLL_MS + Math.random() * POLL_SPREAD_MS);
    };
    async function tick() {
      if (document.hidden) return;
      await load();
      schedule();
    }
    void tick();
    const onVisible = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      if (Date.now() - lastLoad.current < VISIBLE_GAP_MS) schedule();
      else void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (ready) setArmed(true);
  }, [ready]);

  useEffect(() => {
    if (!fresh.size) return;
    const timeout = window.setTimeout(() => setFresh(new Set()), 700);
    return () => window.clearTimeout(timeout);
  }, [fresh]);

  useEffect(() => {
    // iOS Safari only shows :active press states when a touch listener exists.
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);

  async function retry() {
    setRetrying(true);
    await load();
    setRetrying(false);
  }

  /** Save tapped: the result is in the list now; the sheet gets it in the background. */
  function save(entry: EntryInput, allowTaken: boolean) {
    return outbox.add(entry, allowTaken);
  }

  const table = useMemo(() => standings(counted), [counted]);
  const onSheet = mode === "service-account" || mode === "apps-script";
  // Apps Script before version 3 refuses a result without a district; the other connections take it.
  const districtOptional = mode !== null && (mode !== "apps-script" || (scriptVersion ?? 0) >= 3);
  const hasNotices = Boolean(banner) || mode === "local" || mode === "unconfigured";
  const actions = { onRetry: outbox.retry, onSaveAnyway: outbox.saveAnyway, onRemove: outbox.remove };

  return (
    <IconContext.Provider value={ICON_DEFAULTS}>
      <div className="mx-auto w-full max-w-xl px-4 pb-16 sm:px-6 lg:max-w-6xl lg:px-8">
        <Masthead />
        <SectionNav />

        <main
          className="mt-2 flex animate-rise-in flex-col gap-4 sm:gap-6 lg:mt-0 lg:grid lg:grid-cols-2 lg:items-start"
          style={{ animationDelay: "80ms" }}
        >
          {hasNotices ? (
            <div className="flex flex-col gap-4 sm:gap-6 lg:col-span-2">
              {banner ? (
                <Callout tone="error" size="lg" role="alert">
                  <p className="font-medium">{banner}</p>
                  <p className="mt-1 text-red-800">The page tries again every 15 to 20 seconds.</p>
                  <button
                    type="button"
                    onClick={retry}
                    disabled={retrying}
                    className="pressable mt-3 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-red-900 ring-1 ring-red-200 hover:bg-red-50 disabled:cursor-wait"
                  >
                    <ArrowClockwiseIcon className="size-4" />
                    {retrying ? "Trying again…" : "Try again"}
                  </button>
                </Callout>
              ) : null}
              {mode === "local" ? (
                <SheetConnect
                  waiting={serverRows}
                  onConnected={(next) => {
                    generation.current += 1;
                    setServerRows(newestFirst(next));
                    setConfirmed([]);
                    setMode("apps-script");
                    setLink("live");
                    setBanner("");
                    setUpdatedAt(new Date().toISOString());
                  }}
                />
              ) : mode === "unconfigured" ? (
                <Callout tone="warning" size="lg">
                  <p className="font-medium">Google Sheets is not connected</p>
                  <p className="mt-1">Results cannot be saved on this deployment until the sheet is connected.</p>
                </Callout>
              ) : null}
            </div>
          ) : null}

          <EntryForm
            results={counted}
            points={points}
            mode={mode}
            ready={ready}
            pinRequired={pinRequired}
            lookupEnabled={bibLookup}
            districtOptional={districtOptional}
            outbox={outbox.items}
            wasSaved={outbox.wasSaved}
            onSubmit={save}
            {...actions}
          />

          <div className="flex flex-col gap-4 sm:gap-6">
            <ResultsList results={rows} fresh={fresh} link={link} updatedAt={updatedAt} ready={ready} {...actions} />
            <Leaderboard rows={table} points={points} ready={ready} />
          </div>
        </main>

        {onSheet ? (
          <p className="mt-8 text-center text-sm text-stone-500">
            Everyone on this page sees the same list. It refreshes every 15 to 20 seconds.
          </p>
        ) : null}
        <footer className="mt-6 flex items-center justify-center gap-2 text-xs text-stone-400">
          <BrandMark className="size-4 rounded-[4px]" />
          <span>
            <span className="font-medium text-stone-500">{BRAND.name}</span> · {BRAND.tagline}
          </span>
        </footer>
      </div>
    </IconContext.Provider>
  );
}

/** An unsent save, shown in the list as if it were in the sheet (marked when it didn't go through). */
function outboxRow(item: OutboxItem, points: PointTable): ShownRow {
  return {
    ...item.entry,
    id: `save-${item.key}`,
    // After every sheet row with the same time.
    sheetRow: Number.MAX_SAFE_INTEGER,
    timestamp: item.createdAt,
    points: points[item.entry.position],
    pending: item,
  };
}

function Masthead() {
  return (
    <header className="animate-rise-in pt-5 pb-4 sm:pt-8 sm:pb-6">
      <div className="flex items-center gap-3">
        <BrandMark className="size-10 shrink-0 rounded-xl shadow-sm" />
        <div className="min-w-0 flex-1">
          <p className="text-base/5 font-semibold tracking-tight text-stone-900">{BRAND.name}</p>
          <p className="truncate text-sm text-stone-500">{BRAND.tagline}</p>
        </div>
        {/* Dropdown lists for the form. Out of the way of entry, one tap from the top. */}
        <Link
          href="/settings"
          aria-label="Settings"
          title="Settings"
          className="pressable -mr-2 inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl px-2 text-sm font-medium text-stone-500 hover:bg-stone-200/60 hover:text-stone-900"
        >
          <GearSixIcon className="size-6" />
          <span className="hidden sm:inline">Settings</span>
        </Link>
      </div>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-stone-900 sm:mt-4 sm:text-3xl">Jharkhand State Masters</h1>
      <p className="mt-1 text-base text-stone-600">
        <span className="block sm:inline">6th Athletics Championship</span>
        <span aria-hidden="true" className="hidden px-2 text-stone-400 sm:inline">
          ·
        </span>
        <span className="block sm:inline">3rd Great Jharkhand Run</span>
      </p>
      <p className="mt-1 text-sm text-stone-500">21–22 November 2026 · JRD Tata Sports Complex, Jamshedpur</p>
    </header>
  );
}
