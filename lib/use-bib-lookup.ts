"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { RegisteredAthlete } from "@/lib/types";

export type LookupReply =
  | { kind: "found"; bib: string; athletes: RegisteredAthlete[] }
  | { kind: "not-found"; bib: string }
  | { kind: "error"; bib: string; message: string };

type Request = { bib: string; explicit: boolean; controller: AbortController; timedOut: boolean };

/** One athlete from the reply, with every field present, so the form never trips on a missing one. */
function asAthlete(value: unknown): RegisteredAthlete {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const text = (field: unknown) => (typeof field === "string" ? field : "");
  return {
    bib: text(raw.bib),
    name: text(raw.name),
    district: text(raw.district),
    gender: raw.gender === "Men" || raw.gender === "Women" ? raw.gender : null,
    genderText: text(raw.genderText),
    age: text(raw.age),
    events: Array.isArray(raw.events) ? raw.events.filter((event): event is string => typeof event === "string") : [],
  };
}

const TIMEOUT_MS = 15_000;

/**
 * Looks bibs up in the participant list, one at a time. A newer lookup or
 * cancel() drops the reply of an older one, so a slow answer never fills the
 * form for a bib that has since changed.
 */
export function useBibLookup(onReply: (reply: LookupReply, explicit: boolean) => void) {
  const replyRef = useRef(onReply);
  const active = useRef<Request | null>(null);
  /** The bib whose reply was handed over last, until cancel() or the next lookup. */
  const settled = useRef<string | null>(null);

  // The reply is handed to the latest render's handler, which sees the latest form values.
  useLayoutEffect(() => {
    replyRef.current = onReply;
  });

  useEffect(() => () => active.current?.controller.abort(), []);

  const cancel = useCallback(() => {
    active.current?.controller.abort();
    active.current = null;
    settled.current = null;
  }, []);

  /**
   * Starts a lookup and returns true. Returns false when there is nothing new
   * to do: this bib is already being looked up (a tap on Find then still
   * counts when the answer lands), or it was just looked up and this isn't a
   * tap on Find.
   */
  const find = useCallback((bib: string, explicit: boolean) => {
    const current = active.current;
    if (current && current.bib === bib) {
      if (explicit) current.explicit = true;
      return false;
    }
    if (!explicit && settled.current === bib) return false;
    current?.controller.abort();
    const request: Request = { bib, explicit, controller: new AbortController(), timedOut: false };
    active.current = request;
    settled.current = null;
    void run(request);
    return true;

    async function run(job: Request) {
      const timer = window.setTimeout(() => {
        job.timedOut = true;
        job.controller.abort();
      }, TIMEOUT_MS);
      let reply: LookupReply;
      try {
        const response = await fetch(`/api/participants?bib=${encodeURIComponent(job.bib)}`, {
          cache: "no-store",
          signal: job.controller.signal,
        });
        const data = (await response.json().catch(() => ({}))) as { ok?: boolean; athletes?: unknown; error?: unknown };
        if (response.ok && data.ok) {
          const athletes = Array.isArray(data.athletes) ? data.athletes.map(asAthlete) : [];
          reply = athletes.length ? { kind: "found", bib: job.bib, athletes } : { kind: "not-found", bib: job.bib };
        } else {
          reply = { kind: "error", bib: job.bib, message: typeof data.error === "string" ? data.error : "" };
        }
      } catch {
        // Replaced by a newer lookup or cancelled: nobody is waiting for this answer.
        if (job.controller.signal.aborted && !job.timedOut) return;
        reply = {
          kind: "error",
          bib: job.bib,
          message: job.timedOut ? "The participant list took too long to answer." : "Check the connection.",
        };
      } finally {
        window.clearTimeout(timer);
      }
      if (active.current !== job) return;
      active.current = null;
      settled.current = job.bib;
      replyRef.current(reply, job.explicit);
    }
  }, []);

  return { find, cancel };
}
