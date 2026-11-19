"use client";

import type { RefObject } from "react";
import { CheckIcon, CircleNotchIcon } from "@phosphor-icons/react";
import { Callout, cx } from "@/components/ui";
import type { EventOption } from "@/lib/form-options";
import { eventFor, type DistrictMatch } from "@/lib/match";
import type { RegisteredAthlete } from "@/lib/types";

/** What filling the form from one athlete did, for the notes under the bib. */
export type FillReport = {
  /** District as written in the participant list, and what it matched in the district list. */
  districtText: string;
  district: DistrictMatch;
  /** The official typed a different name, or chose a district, while the lookup ran; theirs stayed. */
  keptName: boolean;
  keptDistrict: boolean;
  /** The event label the form now saves under, when the lookup changed the event, category or age group. */
  savingUnder: string | null;
  /** One of several athletes with this bib, picked because this category is selected. */
  pickedBy: string | null;
};

export type LookupState =
  | { kind: "idle" }
  /** Find was tapped with no bib, or with characters a bib can't have. */
  | { kind: "invalid"; bib: string }
  | { kind: "loading"; bib: string }
  | { kind: "found"; bib: string; athletes: RegisteredAthlete[]; picked: number | null; report: FillReport | null }
  /**
   * The bib is in the participant list, but not in the selected category.
   * others: the categories it is registered in, as the form names them.
   */
  | { kind: "no-match"; bib: string; athletes: RegisteredAthlete[]; category: string; others: string[] }
  | { kind: "not-found"; bib: string }
  | { kind: "error"; bib: string; message: string };

type Props = {
  state: LookupState;
  /** The form's events and the selected one, so registered events can be tapped to choose them. */
  events: EventOption[];
  currentEventId: string;
  /** Fills the form from athletes[index] when a bib is shared. */
  onPick: (index: number) => void;
  /** Selects a registered event in the form. */
  onChooseEvent: (eventId: string) => void;
  firstChoiceRef: RefObject<HTMLButtonElement | null>;
};

type Note = { text: string; strong?: boolean };

/**
 * Result of the bib lookup, under the bib field. A found athlete gets a plain
 * "found" card: the form fills what it can, adding options the LIST tab
 * lacks, and leaves the rest blank, without warnings.
 */
export function BibStatus({ state, events, currentEventId, onPick, onChooseEvent, firstChoiceRef }: Props) {
  if (state.kind === "idle" || state.kind === "invalid") return null;

  if (state.kind === "loading") {
    return (
      <p className="mt-3 flex items-center gap-2 text-sm text-stone-500">
        <CircleNotchIcon className="size-4 animate-spin" />
        Looking up bib {state.bib}…
      </p>
    );
  }

  if (state.kind === "not-found") {
    return (
      <Callout tone="warning" className="mt-3 animate-enter">
        <p className="font-medium">Bib not found — enter manually</p>
      </Callout>
    );
  }

  if (state.kind === "no-match") {
    const [other, ...more] = state.others;
    return (
      <Callout tone="warning" className="mt-3 animate-enter">
        <p className="font-medium">
          Bib {state.bib} isn&apos;t registered for {state.category} — enter manually
        </p>
        {other ? (
          <p className="mt-1">
            It&apos;s registered for {state.others.join(" and ")}.
            {more.length ? null : ` Choose ${other} above to fill it in.`}
          </p>
        ) : null}
      </Callout>
    );
  }

  if (state.kind === "error") {
    return (
      <Callout tone="error" className="mt-3 animate-enter">
        <p className="font-medium">Couldn&apos;t check the participant list — enter manually</p>
        {state.message ? <p className="mt-1">{state.message}</p> : null}
      </Callout>
    );
  }

  const { athletes, picked, report } = state;
  const athlete = picked === null ? null : athletes[picked];
  const shared = athletes.length > 1;
  const notes = athlete && report ? notesFor(report) : [];
  const title = !shared
    ? `Bib ${state.bib} found`
    : `Bib ${state.bib} is shared by ${athletes.length} athletes${athlete ? "" : ". Choose one."}`;

  return (
    // Yellow only while a shared bib still needs one of its athletes chosen.
    <Callout tone={athlete ? "success" : "warning"} className="mt-3 animate-enter">
      <p className="font-medium">{title}</p>
      {shared ? (
        <ul className="mt-2 flex flex-col gap-2">
          {athletes.map((item, index) => {
            const on = index === picked;
            return (
              <li key={index}>
                <button
                  ref={index === 0 ? firstChoiceRef : undefined}
                  type="button"
                  onClick={() => onPick(index)}
                  aria-pressed={on}
                  className={cx(
                    "pressable flex min-h-12 w-full items-center gap-3 rounded-xl bg-white px-3 py-2 text-left hover:bg-stone-50",
                    on ? "ring-2 ring-emerald-600" : "ring-1 ring-stone-900/10",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-stone-900 wrap-break-word">
                      {item.name || "No name in the list"}
                    </span>
                    <span className="block text-stone-600">
                      {[item.gender ?? item.genderText, item.district].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {on ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckIcon className="size-4" />
                      {/* Narrow phones keep the row for the name; the ring and the note say the same. */}
                      <span className="max-[399px]:sr-only">Filled in</span>
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : athlete && summary(athlete, report) ? (
        <p className="mt-1 wrap-break-word">{summary(athlete, report)}</p>
      ) : null}
      {notes.map((note) => (
        <p key={note.text} className={cx("mt-1", note.strong && "font-medium")}>
          {note.text}
        </p>
      ))}
      {athlete?.events.length ? (
        <div className="mt-2">
          <p className="text-xs font-medium">Registered for</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {athlete.events.map((label) => {
              const event = eventFor(label, events);
              if (!event) {
                return (
                  <li key={label} className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-stone-700 ring-1 ring-stone-900/10">
                    {label}
                  </li>
                );
              }
              const on = event.id === currentEventId;
              // A registered event the form knows: tap it to choose that event.
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => onChooseEvent(event.id)}
                    aria-pressed={on}
                    className={cx(
                      "pressable inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-medium",
                      on
                        ? "bg-stone-900 text-white"
                        : "bg-white text-stone-800 ring-1 ring-stone-900/15 hover:bg-stone-50",
                    )}
                  >
                    {on ? <CheckIcon className="size-4" /> : null}
                    {label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Callout>
  );
}

/** "Name · District · Men", with the district as the form has it when it matched. Missing parts are left out. */
function summary(athlete: RegisteredAthlete, report: FillReport | null) {
  const district = report?.district.status === "matched" ? report.district.value : athlete.district;
  return [athlete.name, district, athlete.gender ?? athlete.genderText].filter(Boolean).join(" · ");
}

/** What the lookup did. A field it couldn't fill gets no note: it is just left blank. */
function notesFor(report: FillReport): Note[] {
  const notes: Note[] = [];
  if (report.pickedBy) {
    notes.push({ text: `Filled in the ${report.pickedBy} entry, because ${report.pickedBy} is selected.` });
  }
  if (report.keptName) notes.push({ text: "Kept the name you typed." });
  if (report.district.status === "matched" && !report.district.exact) {
    notes.push({ text: `District listed as “${report.districtText}”.` });
  }
  if (report.keptDistrict) notes.push({ text: "Kept the district you chose." });
  if (report.savingUnder) notes.push({ text: `Now saving under ${report.savingUnder}.`, strong: true });
  return notes;
}
