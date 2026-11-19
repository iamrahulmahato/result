"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { sameResult } from "@/lib/standings";
import type { EntryInput, Result, TakenPlace } from "@/lib/types";

/** A row in the results list, with the save behind it while the sheet hasn't confirmed it. */
export type ShownRow = Result & { pending?: OutboxItem };

/** A result saved on this phone that the Google Sheet hasn't confirmed yet. */
export type OutboxItem = {
  key: string;
  entry: Omit<EntryInput, "pin" | "allowTaken">;
  /** Save even if someone else has the place: the official saw it was taken, or chose Save anyway. */
  allowTaken: boolean;
  /** When Save was tapped. */
  createdAt: string;
  /**
   * sending: on its way, or waiting its turn. failed: the sheet didn't take
   * it. taken: someone else already has this place in this event.
   */
  status: "sending" | "failed" | "taken";
  /** Why it wasn't saved, in words for the official. */
  error: string;
  taken: TakenPlace | null;
  /** Read back after a reload: it may have reached the sheet already, so it waits for the next list. */
  restored?: boolean;
};

type Outcome =
  | { kind: "saved"; result: Result; duplicate: boolean }
  | { kind: "taken"; taken: TakenPlace; error: string }
  | { kind: "failed"; error: string; retry: boolean };

const STORAGE_KEY = "jma.outbox";
const TIMEOUT_MS = 30_000;
/** Waits before the 2nd and 3rd try, when the connection or the sheet had a problem. */
const RETRY_DELAYS_MS = [2_000, 5_000];
const MAX_ITEMS = 50;

type Options = {
  /** The sheet has the row. result is the server's copy; duplicate when it was there already. */
  onSaved: (item: OutboxItem, result: Result, duplicate: boolean) => void;
};

/**
 * Saves results in the background, one at a time and in the order they were
 * entered, so the form never waits for Google. A save that doesn't go through
 * stays here, marked failed or taken, until the official retries or removes
 * it. Unsent saves are kept on the phone, so a reload doesn't lose them.
 */
export function useOutbox({ onSaved }: Options) {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const itemsRef = useRef<OutboxItem[]>([]);
  const savedRef = useRef(onSaved);
  const pumping = useRef(false);
  const disposed = useRef(false);
  /** Keys of saves the sheet has, this page load. A key that left the outbox without being here was removed. */
  const savedKeys = useRef(new Set<string>());

  useLayoutEffect(() => {
    savedRef.current = onSaved;
  });

  const commit = useCallback((next: OutboxItem[]) => {
    itemsRef.current = next;
    setItems(next);
    try {
      // "restored" is about this page load only.
      if (next.length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next, (key, value) => (key === "restored" ? undefined : value)));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage blocked: the saves still go out while the page is open.
    }
  }, []);

  const pump = useCallback(async () => {
    if (pumping.current) return;
    pumping.current = true;
    try {
      while (!disposed.current) {
        const item = itemsRef.current.find((entry) => entry.status === "sending" && !entry.restored);
        if (!item) break;
        const outcome = await deliver(item, () => itemsRef.current.some((entry) => entry.key === item.key));
        const still = itemsRef.current.some((entry) => entry.key === item.key);
        if (outcome.kind === "saved") {
          savedKeys.current.add(item.key);
          commit(itemsRef.current.filter((entry) => entry.key !== item.key));
          savedRef.current(item, outcome.result, outcome.duplicate);
        } else if (still) {
          commit(
            itemsRef.current.map((entry) =>
              entry.key === item.key
                ? {
                    ...entry,
                    status: outcome.kind,
                    error: outcome.error,
                    taken: outcome.kind === "taken" ? outcome.taken : null,
                  }
                : entry,
            ),
          );
        }
      }
    } finally {
      pumping.current = false;
    }
  }, [commit]);

  // Saves left from before a reload.
  useEffect(() => {
    disposed.current = false;
    const restored = readStored();
    if (restored.length) commit(restored);
    return () => {
      disposed.current = true;
    };
  }, [commit]);

  /** Queues a save and returns its key. The form can go on to the next result straight away. */
  const add = useCallback(
    (entry: EntryInput, allowTaken: boolean) => {
      const item: OutboxItem = {
        key: newKey(),
        entry: {
          event: entry.event,
          position: entry.position,
          athleteName: entry.athleteName,
          district: entry.district,
          bib: entry.bib,
          enteredBy: entry.enteredBy,
        },
        allowTaken,
        createdAt: new Date().toISOString(),
        status: "sending",
        error: "",
        taken: null,
      };
      commit([...itemsRef.current, item].slice(-MAX_ITEMS));
      void pump();
      return item.key;
    },
    [commit, pump],
  );

  const resend = useCallback(
    (key: string, allowTaken?: boolean) => {
      commit(
        itemsRef.current.map((entry) =>
          entry.key === key && entry.status !== "sending"
            ? { ...entry, status: "sending" as const, error: "", taken: null, allowTaken: allowTaken ?? entry.allowTaken }
            : entry,
        ),
      );
      void pump();
    },
    [commit, pump],
  );

  const retry = useCallback((key: string) => resend(key), [resend]);
  const saveAnyway = useCallback((key: string) => resend(key, true), [resend]);
  const remove = useCallback(
    (key: string) => commit(itemsRef.current.filter((entry) => entry.key !== key || entry.status === "sending")),
    [commit],
  );

  /**
   * Called with every list from the server. A save that turns up in it (it
   * timed out but reached the sheet, or it was sent before a reload) is done.
   * Saves restored after a reload that aren't in it are sent again.
   */
  const reconcile = useCallback(
    (rows: Result[]) => {
      const current = itemsRef.current;
      const settled = (entry: OutboxItem) =>
        (entry.status !== "sending" || entry.restored) && rows.some((row) => sameResult(row, entry.entry));
      for (const entry of current) if (settled(entry)) savedKeys.current.add(entry.key);
      const next = current
        .filter((entry) => !settled(entry))
        .map((entry) => (entry.restored ? { ...entry, restored: false } : entry));
      if (next.length !== current.length || current.some((entry) => entry.restored)) commit(next);
      void pump();
    },
    [commit, pump],
  );

  /** Whether the sheet has this save. False while it is in the outbox, and after the official removed it. */
  const wasSaved = useCallback((key: string) => savedKeys.current.has(key), []);

  return { items, add, retry, saveAnyway, remove, reconcile, wasSaved };
}

async function deliver(item: OutboxItem, wanted: () => boolean): Promise<Outcome> {
  let outcome = await sendOnce(item);
  for (const delay of RETRY_DELAYS_MS) {
    if (outcome.kind !== "failed" || !outcome.retry) break;
    await new Promise((resolve) => window.setTimeout(resolve, delay));
    if (!wanted()) break;
    outcome = await sendOnce(item);
  }
  return outcome;
}

async function sendOnce(item: OutboxItem): Promise<Outcome> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch("/api/results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The same key on every try, so the server can tell a retry from a new save.
      body: JSON.stringify({ ...item.entry, pin: currentPin(), allowTaken: item.allowTaken, saveKey: item.key }),
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: unknown;
      duplicate?: unknown;
      taken?: unknown;
      error?: unknown;
    };
    const message = typeof data.error === "string" ? data.error : "";
    if (response.ok && data.ok && data.result && typeof data.result === "object") {
      return { kind: "saved", result: asResult(data.result, item), duplicate: data.duplicate === true };
    }
    const taken = response.status === 409 ? asTaken(data.taken) : null;
    if (taken) return { kind: "taken", taken, error: message };
    const retry = response.status >= 500 || response.status === 408 || response.status === 429;
    return { kind: "failed", error: message || (retry ? "The Google Sheet didn't answer." : "The sheet refused it."), retry };
  } catch {
    return {
      kind: "failed",
      error: controller.signal.aborted ? "The Google Sheet took too long to answer." : "No connection.",
      retry: true,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/** The entry code the form keeps for this tab; a retry uses the one typed now. */
function currentPin() {
  try {
    return window.sessionStorage.getItem("jma.pin") ?? "";
  } catch {
    return "";
  }
}

function newKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Pages opened over plain http on the local network have no randomUUID.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asTaken(value: unknown): TakenPlace | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const athleteName = text(raw.athleteName);
  return athleteName
    ? { athleteName, district: text(raw.district), enteredBy: text(raw.enteredBy), timestamp: text(raw.timestamp) }
    : null;
}

/** The server's copy of the saved row, with the entry filling any gap. */
function asResult(value: object, item: OutboxItem): Result {
  const raw = value as Record<string, unknown>;
  const position = raw.position === 1 || raw.position === 2 || raw.position === 3 ? raw.position : item.entry.position;
  return {
    id: text(raw.id) || `outbox-${item.key}`,
    sheetRow: typeof raw.sheetRow === "number" && Number.isFinite(raw.sheetRow) ? raw.sheetRow : 0,
    timestamp: text(raw.timestamp) || item.createdAt,
    event: text(raw.event) || item.entry.event,
    position,
    athleteName: text(raw.athleteName) || item.entry.athleteName,
    district: text(raw.district) || item.entry.district,
    bib: typeof raw.bib === "string" ? raw.bib : item.entry.bib,
    points: typeof raw.points === "number" && Number.isFinite(raw.points) ? raw.points : 0,
    enteredBy: typeof raw.enteredBy === "string" ? raw.enteredBy : item.entry.enteredBy,
  };
}

/** Unsent saves kept from before a reload. Those that were on their way wait for the next list. */
function readStored(): OutboxItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const items: OutboxItem[] = [];
  for (const value of parsed.slice(-MAX_ITEMS)) {
    if (!value || typeof value !== "object") continue;
    const raw = value as Record<string, unknown>;
    const entry = raw.entry && typeof raw.entry === "object" ? (raw.entry as Record<string, unknown>) : null;
    const position = entry?.position;
    if (!entry || typeof raw.key !== "string" || (position !== 1 && position !== 2 && position !== 3)) continue;
    // District may be empty.
    if (!text(entry.event) || !text(entry.athleteName)) continue;
    const status = raw.status === "failed" || raw.status === "taken" ? raw.status : "sending";
    items.push({
      key: raw.key,
      entry: {
        event: text(entry.event),
        position,
        athleteName: text(entry.athleteName),
        district: text(entry.district),
        bib: text(entry.bib),
        enteredBy: text(entry.enteredBy),
      },
      allowTaken: raw.allowTaken === true,
      createdAt: text(raw.createdAt) || new Date().toISOString(),
      status,
      error: text(raw.error),
      taken: status === "taken" ? asTaken(raw.taken) : null,
      restored: status === "sending",
    });
  }
  return items;
}
