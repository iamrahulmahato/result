"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowClockwiseIcon, GearSixIcon, IconContext, PersonSimpleRunIcon } from "@phosphor-icons/react";
import { EntryForm } from "@/components/EntryForm";
import { Leaderboard } from "@/components/Leaderboard";
import { ResultsList } from "@/components/ResultsList";
import { SectionNav } from "@/components/SectionNav";
import { SheetConnect } from "@/components/SheetConnect";
import { Callout, ICON_DEFAULTS } from "@/components/ui";
import { POINTS } from "@/lib/catalog";
import { applySheetLists } from "@/lib/form-options";
import { parsePointTable, sameTable, type PointTable } from "@/lib/points";
import { newestFirst, standings } from "@/lib/standings";
import type { EntryInput, Mode, Result } from "@/lib/types";

const POLL_MS = 12000;

export function ResultsDesk() {
  const [results, setResults] = useState<Result[]>([]);
  // Points for 1st, 2nd and 3rd, from the sheet's Config tab when connected.
  const [points, setPoints] = useState<PointTable>(POINTS);
  const [mode, setMode] = useState<Mode | null>(null);
  const [ready, setReady] = useState(false);
  const [pinRequired, setPinRequired] = useState(false);
  // Bib lookup is on unless the server says PARTICIPANTS_SHEET_ID=off.
  const [bibLookup, setBibLookup] = useState(true);
  const [updatedAt, setUpdatedAt] = useState("");
  const [link, setLink] = useState<"live" | "local" | "down">("live");
  const [banner, setBanner] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [seenKey, setSeenKey] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const generation = useRef(0);
  const idKey = results.map((row) => row.id).join("\n");

  if (idKey !== seenKey) {
    const previous = seenKey;
    setSeenKey(idKey);
    if (armed && previous !== null) {
      const known = new Set(previous.split("\n").filter(Boolean));
      const arrived = idKey.split("\n").filter((id) => id && !known.has(id));
      if (arrived.length) setFresh(new Set(arrived));
    }
  }

  const load = useCallback(async () => {
    const stamp = generation.current;
    try {
      const response = await fetch("/api/results", { cache: "no-store" });
      const data = (await response.json()) as {
        ok?: boolean;
        mode?: Mode;
        pinRequired?: boolean;
        bibLookup?: boolean;
        updatedAt?: string;
        points?: unknown;
        lists?: unknown;
        listsStatus?: unknown;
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
      setResults((current) => keepRecentExtras(current, server));
      const table = parsePointTable(data.points);
      setPoints((current) => (sameTable(current, table) ? current : table));
      setMode(data.mode ?? null);
      setPinRequired(Boolean(data.pinRequired));
      setBibLookup(data.bibLookup !== false);
      // The form's dropdowns follow the LIST tab on every refresh.
      applySheetLists(data.lists, data.listsStatus);
      setUpdatedAt(data.updatedAt ?? new Date().toISOString());
      setLink(data.mode === "local" ? "local" : "live");
      setBanner("");
      setReady(true);
      return true;
    } catch {
      if (stamp !== generation.current) return false;
      setLink("down");
      setBanner("Could not refresh results.");
      setReady(true);
      return false;
    }
  }, []);

  useEffect(() => {
    let timer = 0;
    const start = () => {
      timer = window.setInterval(() => {
        if (!document.hidden) void load();
      }, POLL_MS);
    };
    void load();
    start();
    const onVisible = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      void load();
      start();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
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

  async function save(entry: EntryInput) {
    const response = await fetch("/api/results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
    const data = (await response.json()) as { ok?: boolean; error?: string; result?: Result };
    if (!response.ok || !data.result) {
      throw new Error(data.error || "Could not save that result.");
    }
    const saved = data.result;
    generation.current += 1;
    setResults((current) => newestFirst([saved, ...current.filter((row) => row.id !== saved.id)]));
    setLink(mode === "local" ? "local" : "live");
    setBanner("");
    void load();
  }

  const table = useMemo(() => standings(results), [results]);
  const onSheet = mode === "service-account" || mode === "apps-script";
  const hasNotices = Boolean(banner) || mode === "local" || mode === "unconfigured";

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
                  <p className="mt-1 text-red-800">The page keeps trying every few seconds.</p>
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
                  waiting={results}
                  onConnected={(next) => {
                    generation.current += 1;
                    setResults(newestFirst(next));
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
            results={results}
            points={points}
            mode={mode}
            ready={ready}
            pinRequired={pinRequired}
            lookupEnabled={bibLookup}
            onSubmit={save}
          />

          <div className="flex flex-col gap-4 sm:gap-6">
            <ResultsList results={results} fresh={fresh} link={link} updatedAt={updatedAt} ready={ready} />
            <Leaderboard rows={table} points={points} ready={ready} />
          </div>
        </main>

        {onSheet ? (
          <p className="mt-8 text-center text-sm text-stone-500">
            Everyone on this page sees the same list. It refreshes every few seconds.
          </p>
        ) : null}
      </div>
    </IconContext.Provider>
  );
}

function Masthead() {
  return (
    <header className="animate-rise-in pt-6 pb-4 sm:pt-8 sm:pb-6">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-white shadow-sm">
          <PersonSimpleRunIcon weight="fill" className="size-6" />
        </span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-stone-900">21–22 November 2026</p>
          <p className="text-stone-500">JRD Tata Sports Complex, Jamshedpur</p>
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
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Jharkhand State Masters</h1>
      <p className="mt-1 text-base text-stone-600">
        <span className="block sm:inline">6th Athletics Championship</span>
        <span aria-hidden="true" className="hidden px-2 text-stone-400 sm:inline">
          ·
        </span>
        <span className="block sm:inline">3rd Great Jharkhand Run</span>
      </p>
    </header>
  );
}

function keepRecentExtras(current: Result[], server: Result[]) {
  const seen = new Set(server.map((row) => row.id));
  const now = Date.now();
  const extras = current.filter((row) => {
    if (seen.has(row.id)) return false;
    const time = Date.parse(row.timestamp);
    return !Number.isNaN(time) && now - time < 60_000;
  });
  return newestFirst([...extras, ...server]);
}
