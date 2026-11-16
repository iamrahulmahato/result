"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import {
  CheckCircleIcon,
  CheckIcon,
  CircleNotchIcon,
  FlagIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
} from "@phosphor-icons/react";
import { BibStatus, type FillReport, type LookupState } from "@/components/BibStatus";
import {
  DEFAULT_OPTIONS,
  agesFor,
  formatEvent,
  useFormOptions,
  useListsInfo,
  type EventOption,
  type ListsInfo,
} from "@/lib/form-options";
import {
  ageGroupFor,
  categoryForGender,
  genderFromText,
  matchDistrict,
  registeredBand,
  registeredEvents,
} from "@/lib/match";
import { pointsLabel, type PointTable } from "@/lib/points";
import { placeLabel } from "@/lib/standings";
import { FORMULA_RULE, looksLikeFormula } from "@/lib/text";
import type { EntryInput, Mode, Position, RegisteredAthlete, Result } from "@/lib/types";
import { useBibLookup, type LookupReply } from "@/lib/use-bib-lookup";
import {
  Callout,
  CardHeader,
  Field,
  MedalDot,
  Select,
  button,
  card,
  cx,
  describedBy,
  fieldBase,
} from "@/components/ui";

const PLACES: Position[] = [1, 2, 3];
const BIB_PATTERN = /^[A-Za-z0-9-]+$/;
const NO_PROBLEMS = { name: "", district: "", bib: "", pin: "" };

type Props = {
  results: Result[];
  /** Points for each place, from the sheet's Config tab when connected. */
  points: PointTable;
  mode: Mode | null;
  ready: boolean;
  pinRequired: boolean;
  /** Shows Find next to the bib, which fills the athlete in from the participant list. */
  lookupEnabled: boolean;
  onSubmit: (entry: EntryInput) => Promise<void>;
};

type Confirmation = { tone: "success" | "warning"; title: string; detail: string };

export function EntryForm({ results, points, mode, ready, pinRequired, lookupEnabled, onSubmit }: Props) {
  const options = useFormOptions();
  const listsInfo = useListsInfo();
  const [eventId, setEventId] = useState(DEFAULT_OPTIONS.events[0].id);
  const [category, setCategory] = useState(DEFAULT_OPTIONS.categories[0]);
  const [age, setAge] = useState("");
  const [position, setPosition] = useState<Position>(1);
  const [athleteName, setAthleteName] = useState("");
  const [district, setDistrict] = useState("");
  const [bib, setBib] = useState("");
  const [enteredBy, setEnteredBy] = useState("");
  const [pin, setPin] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [phase, setPhase] = useState<"idle" | "saving" | "saved">("idle");
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [confirmKey, setConfirmKey] = useState(0);
  const [stuck, setStuck] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const districtRef = useRef<HTMLSelectElement>(null);
  const bibRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const actionEnd = useRef<HTMLDivElement>(null);
  const savedTimer = useRef<number | null>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const firstChoiceRef = useRef<HTMLButtonElement>(null);
  const [lookup, setLookup] = useState<LookupState>({ kind: "idle" });
  /** What the last lookup put in the form, so a different bib can take it out again. */
  const autoFilled = useRef<{ name?: string; district?: string }>({});
  /** Fields changed while a lookup ran. Its answer leaves them as they are. */
  const typedDuring = useRef({ name: false, district: false });
  /** Move focus to the athletes when a shared bib needs a choice. */
  const focusChoice = useRef(false);
  /** Move focus to the registered events when it isn't clear which one to save under. */
  const focusEvent = useRef(false);
  const firstEventRef = useRef<HTMLButtonElement>(null);
  const bibLookup = useBibLookup(handleReply);
  const uid = useId();
  const ids = {
    title: `${uid}-title`,
    event: `${uid}-event`,
    category: `${uid}-category`,
    age: `${uid}-age`,
    name: `${uid}-name`,
    district: `${uid}-district`,
    bib: `${uid}-bib`,
    by: `${uid}-by`,
    pin: `${uid}-pin`,
  };

  // The lists can change in Settings at any time. A choice that is no longer in
  // its list falls back to the first option (or to "not chosen" for district
  // and Entered by) instead of being saved.
  const eventOption = options.events.find((item) => item.id === eventId) ?? options.events[0];
  const categories = options.categories;
  const activeCategory = categories.includes(category) ? category : categories[0];
  const ages = agesFor(options, eventOption, activeCategory);
  const activeAge = ages.includes(age) ? age : (ages[0] ?? "");
  const eventLabel = formatEvent(eventOption.name, activeCategory, activeAge);
  const activeDistrict = options.districts.includes(district) ? district : "";
  const officials = options.officials;
  const activeOfficial = officials.includes(enteredBy) ? enteredBy : "";
  const segmentedCategory = categories.length <= 3 && categories.every((name) => name.length <= 7);
  // Places already saved for the chosen event. Results arrive newest first, so
  // each place keeps its latest entry.
  const taken = new Map<Position, Result>();
  for (const row of results) {
    if (row.event === eventLabel && !taken.has(row.position)) taken.set(row.position, row);
  }
  const existing = taken.get(position);
  const podiumDone = taken.size === PLACES.length;
  const onSheet = mode === "service-account" || mode === "apps-script";
  const blocked = !ready || mode === "unconfigured";
  const busy = phase === "saving";
  const saved = phase === "saved";

  const trimmedName = athleteName.trim();
  const trimmedBib = bib.trim();
  const problems = {
    name:
      trimmedName.length < 2
        ? trimmedName
          ? "Use at least 2 letters."
          : "Enter the athlete's name."
        : looksLikeFormula(trimmedName)
          ? `Names ${FORMULA_RULE}.`
          : "",
    district: activeDistrict ? "" : "Choose the athlete's district.",
    bib: !trimmedBib || BIB_PATTERN.test(trimmedBib) ? "" : "Use letters, numbers and hyphens only.",
    pin: !pinRequired || pin.trim() ? "" : "Enter the entry code.",
  };
  const valid = !problems.name && !problems.district && !problems.bib && !problems.pin;
  const shown = attempted ? problems : NO_PROBLEMS;
  const bibHint =
    lookupEnabled && lookup.kind === "idle" ? "Find fills in name, district, category, event and age group." : undefined;
  const bibError =
    shown.bib || (lookup.kind === "invalid" ? (lookup.bib ? problems.bib : "Type a bib number first.") : "");

  useEffect(() => {
    const raw = sessionStorage.getItem("jma.draft");
    if (raw) {
      try {
        const draft = JSON.parse(raw) as {
          eventId?: unknown;
          category?: unknown;
          // Names used before Settings existed.
          disciplineId?: unknown;
          gender?: unknown;
          age?: unknown;
          position?: Position;
        };
        const savedEvent = draft.eventId ?? draft.disciplineId;
        const savedCategory = draft.category ?? draft.gender;
        if (typeof savedEvent === "string") setEventId(savedEvent);
        if (typeof savedCategory === "string") setCategory(savedCategory);
        if (typeof draft.age === "string") setAge(draft.age);
        if (draft.position === 1 || draft.position === 2 || draft.position === 3) setPosition(draft.position);
      } catch {
        sessionStorage.removeItem("jma.draft");
      }
    }
    setEnteredBy(localStorage.getItem("jma.official") ?? "");
    setPin(sessionStorage.getItem("jma.pin") ?? "");
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    sessionStorage.setItem(
      "jma.draft",
      JSON.stringify({ eventId: eventOption.id, category: activeCategory, age: activeAge, position }),
    );
    localStorage.setItem("jma.official", enteredBy);
    sessionStorage.setItem("jma.pin", pin);
  }, [hydrated, eventOption.id, activeCategory, activeAge, position, enteredBy, pin]);

  useEffect(() => {
    return () => {
      if (savedTimer.current) window.clearTimeout(savedTimer.current);
    };
  }, []);

  // The save bar pins to the bottom of the screen while the form runs past it.
  // It only shows its lifted edge while it is actually pinned.
  useEffect(() => {
    const end = actionEnd.current;
    if (!end || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      const bottom = entry.rootBounds?.bottom ?? window.innerHeight;
      setStuck(!entry.isIntersecting && entry.boundingClientRect.top > bottom);
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  // A shared bib with no clear match: the athletes to choose from get focus.
  // Several registered events and none selected: the events get focus.
  useEffect(() => {
    if (lookup.kind !== "found") return;
    if (focusChoice.current && lookup.picked === null) {
      focusChoice.current = false;
      firstChoiceRef.current?.focus();
    } else if (focusEvent.current) {
      focusEvent.current = false;
      firstEventRef.current?.focus();
    }
  }, [lookup]);

  /** Looks the bib up. `explicit` is a tap on Find or Enter: focus then moves on when the answer lands. */
  function startLookup(explicit: boolean) {
    if (!lookupEnabled) return;
    const key = bib.trim();
    if (!key || !BIB_PATTERN.test(key)) {
      if (explicit) {
        setLookup({ kind: "invalid", bib: key });
        bibRef.current?.focus();
      }
      return;
    }
    if (bibLookup.find(key, explicit)) {
      typedDuring.current = { name: false, district: false };
      setLookup({ kind: "loading", bib: key });
    }
  }

  function changeBib(value: string) {
    setBib(value);
    if (confirm) setConfirm(null);
    // A different bib: what the old lookup filled in no longer belongs here.
    if (lookup.kind !== "idle" && lookup.bib !== value.trim()) {
      bibLookup.cancel();
      setLookup({ kind: "idle" });
      clearAutoFill();
    }
  }

  /** Takes out what a lookup filled in, unless the official has changed it since. */
  function clearAutoFill() {
    const filled = autoFilled.current;
    if (filled.name !== undefined && athleteName === filled.name) setAthleteName("");
    if (filled.district !== undefined && district === filled.district) setDistrict("");
    autoFilled.current = {};
  }

  function handleReply(reply: LookupReply, explicit: boolean) {
    if (reply.kind !== "found") {
      clearAutoFill();
      setLookup(reply);
      // Not found or not reachable: straight on to typing the name.
      if (explicit) nameRef.current?.focus();
      return;
    }
    const { athletes } = reply;
    const choice = chooseAthlete(athletes, activeCategory);
    if (choice === null) {
      clearAutoFill();
      setLookup({ kind: "found", bib: reply.bib, athletes, picked: null, report: null });
      focusChoice.current = explicit;
      return;
    }
    const report = fill(athletes[choice], {
      changeCategory: athletes.length === 1,
      keepTyped: true,
      explicit,
      pickedBy: athletes.length > 1 ? activeCategory : null,
    });
    setLookup({ kind: "found", bib: reply.bib, athletes, picked: choice, report });
  }

  /** The official chose one of the athletes who share the bib. */
  function pick(index: number) {
    if (lookup.kind !== "found") return;
    const athlete = lookup.athletes[index];
    if (!athlete) return;
    const report = fill(athlete, { changeCategory: true, keepTyped: false, explicit: true, pickedBy: null });
    setLookup({ ...lookup, picked: index, report });
  }

  /**
   * The age group to save under for an athlete in an event and category: the
   * registered one when the event has it (or one band that holds it), else the
   * one selected now, else the event's first. `note` says when to check it.
   */
  function ageFor(athlete: RegisteredAthlete, event: EventOption, inCategory: string) {
    const list = agesFor(options, event, inCategory);
    const fit = ageGroupFor(registeredBand(athlete, event), list);
    if (fit) return { age: fit, note: null };
    const kept = list.includes(activeAge) ? activeAge : (list[0] ?? "");
    const note = athlete.age
      ? `Registered age group ${athlete.age} isn't one of this event's. Check the age group.`
      : kept !== activeAge
        ? "Check the age group."
        : null;
    return { age: kept, note };
  }

  /** A registered event was tapped: save under it, with the athlete's age group for it. */
  function chooseEvent(eventId: string) {
    const event = options.events.find((item) => item.id === eventId);
    if (!event) return;
    setEventId(event.id);
    if (lookup.kind !== "found" || lookup.picked === null || !lookup.report) return;
    const athlete = lookup.athletes[lookup.picked];
    const next = ageFor(athlete, event, activeCategory);
    setAge(next.age);
    const changed = event.id !== eventOption.id || next.age !== activeAge;
    setLookup({
      ...lookup,
      report: {
        ...lookup.report,
        savingUnder: changed ? formatEvent(event.name, activeCategory, next.age) : lookup.report.savingUnder,
        ageNote: next.note,
      },
    });
  }

  /**
   * Fills name, district, event, age group and (for a bib with one athlete, or
   * a chosen one) category from the participant list. The event changes only
   * when it's clear: the selected one stays if the athlete is registered for
   * it, otherwise their only registered event is chosen. Every field stays editable.
   */
  function fill(
    athlete: RegisteredAthlete,
    {
      changeCategory,
      keepTyped,
      explicit,
      pickedBy,
    }: { changeCategory: boolean; keepTyped: boolean; explicit: boolean; pickedBy: string | null },
  ): FillReport {
    const previous = autoFilled.current;
    const next: { name?: string; district?: string } = {};
    const keepName = keepTyped && typedDuring.current.name;
    const keepDistrict = keepTyped && typedDuring.current.district;
    if (confirm) setConfirm(null);

    let name = athleteName;
    if (!keepName) {
      if (athlete.name) {
        name = athlete.name;
        next.name = athlete.name;
        setAthleteName(athlete.name);
        flash(nameRef.current);
      } else if (previous.name !== undefined && athleteName === previous.name) {
        name = "";
        setAthleteName("");
      }
    }

    const match = matchDistrict(athlete.district, options.districts);
    let chosen = activeDistrict;
    if (!keepDistrict) {
      if (match.status === "matched") {
        chosen = match.value;
        next.district = match.value;
        setDistrict(match.value);
        flash(districtRef.current);
      } else if (previous.district !== undefined && district === previous.district) {
        chosen = "";
        setDistrict("");
      }
    }
    autoFilled.current = next;

    // Category from the gender.
    const target = categoryForGender(athlete.gender, categories);
    const nextCategory = changeCategory && target ? target : activeCategory;
    let genderNote: string | null = null;
    if (changeCategory && !target) {
      genderNote = athlete.gender
        ? `Listed as ${athlete.genderText || athlete.gender}. Choose the category above.`
        : athlete.genderText
          ? `Gender listed as “${athlete.genderText}”. Check the category.`
          : "No gender in the participant list. Check the category.";
    }

    // Event: the selected one if the athlete is registered for it, else their only one.
    const registered = registeredEvents(athlete, options.events);
    const keepEvent = !registered.length || registered.some((event) => event.id === eventOption.id);
    const nextEvent = keepEvent ? eventOption : registered.length === 1 ? registered[0] : eventOption;
    const eventUnclear = !keepEvent && registered.length > 1;

    // Age group from the registration, for that event and category.
    const nextAge = ageFor(athlete, nextEvent, nextCategory);

    // Set all three together: the age shown is worked out from these, so setting
    // only the ones that changed could leave a stale age behind.
    setCategory(nextCategory);
    setEventId(nextEvent.id);
    setAge(nextAge.age);
    const changed = nextCategory !== activeCategory || nextEvent.id !== eventOption.id || nextAge.age !== activeAge;

    if (explicit) {
      if (eventUnclear) {
        // Which event to save under comes first; the events get focus once shown.
        focusEvent.current = true;
      } else {
        // On to whatever still needs typing, or to Save when nothing does.
        const nextField = !name.trim() ? nameRef.current : !chosen ? districtRef.current : submitRef.current;
        nextField?.focus();
      }
    }

    return {
      districtText: athlete.district,
      district: match,
      keptName: keepName && Boolean(athlete.name) && athlete.name !== athleteName.trim(),
      keptDistrict: keepDistrict && match.status === "matched" && match.value !== activeDistrict,
      // While the event is still to be chosen, the note asks for that instead.
      savingUnder: changed && !eventUnclear ? formatEvent(nextEvent.name, nextCategory, nextAge.age) : null,
      ageNote: nextAge.note,
      genderNote,
      pickedBy,
    };
  }

  function firstProblemField() {
    if (problems.name) return nameRef.current;
    if (problems.district) return districtRef.current;
    if (problems.bib) return bibRef.current;
    if (problems.pin) return pinRef.current;
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || busy) return;
    if (!valid) {
      setAttempted(true);
      firstProblemField()?.focus();
      return;
    }
    setError("");
    setPhase("saving");
    try {
      await onSubmit({
        event: eventLabel,
        position,
        athleteName: trimmedName,
        district: activeDistrict,
        bib: trimmedBib,
        enteredBy: activeOfficial,
        pin,
      });
      const onSheetNow = mode === "service-account" || mode === "apps-script";
      setConfirm(
        onSheetNow
          ? {
              tone: "success",
              title: "Saved to the sheet",
              detail: `${trimmedName} · ${placeLabel(position)} · ${activeDistrict} · ${pointsLabel(points[position])}`,
            }
          : {
              tone: "warning",
              title: "Saved on this computer only",
              detail: `${trimmedName} is not in the Google Sheet yet.`,
            },
      );
      setConfirmKey((key) => key + 1);
      setAthleteName("");
      setBib("");
      setDistrict("");
      bibLookup.cancel();
      setLookup({ kind: "idle" });
      autoFilled.current = {};
      setAttempted(false);
      setPosition((place) => (place === 3 ? 1 : ((place + 1) as Position)));
      setPhase("saved");
      if (savedTimer.current) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setPhase("idle"), 1400);
      // The next finisher starts from the bib when it can fill in the rest.
      (lookupEnabled ? bibRef : nameRef).current?.focus();
    } catch (caught) {
      setPhase("idle");
      setError(caught instanceof Error ? caught.message : "Could not save that result.");
    }
  }

  // Enter on a phone keyboard moves to the next missing field instead of
  // submitting a half-filled form.
  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || valid) return;
    if (!(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    const next = firstProblemField();
    if (!next || next === event.target) {
      setAttempted(true);
      return;
    }
    next.focus();
  }

  let buttonLabel: ReactNode;
  if (!ready) buttonLabel = "Loading…";
  else if (mode === "unconfigured") buttonLabel = "Sheet not connected";
  else if (busy) buttonLabel = <>Saving<SavingDots /></>;
  else if (saved)
    buttonLabel = (
      <>
        <CheckIcon key={confirmKey} className="size-5 animate-check-in" />
        {onSheet ? "Saved" : "Saved here"}
      </>
    );
  else buttonLabel = `Save ${placeLabel(position)} place`;

  const description =
    mode === "local"
      ? "Preview. Saves on this computer only."
      : mode === "unconfigured"
        ? "Saving is off until the sheet is connected."
        : onSheet
          ? "Saves straight to the Google Sheet."
          : undefined;

  return (
    <form
      id="enter"
      aria-labelledby={ids.title}
      className={cx(card, "scroll-below-nav")}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      autoComplete="off"
      noValidate
    >
      <CardHeader id={ids.title} icon={PencilSimpleIcon} title="Enter result" description={description} />

      <div className="mt-6 flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <Field id={ids.event} label="Event">
            <Select id={ids.event} value={eventOption.id} onChange={(event) => setEventId(event.target.value)}>
              {options.events.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex flex-wrap gap-x-3 gap-y-4">
            {/* Up to three short categories fit as a toggle; three take the whole row. Longer lists use a dropdown. */}
            {segmentedCategory ? (
              <fieldset className={cx("min-w-0 flex-1", categories.length > 2 ? "basis-full" : "basis-36")}>
                <legend className="text-sm font-medium text-stone-700">Category</legend>
                <Segmented
                  name={`${uid}-category`}
                  options={categories}
                  value={activeCategory}
                  onChange={setCategory}
                />
              </fieldset>
            ) : (
              <Field id={ids.category} label="Category" className="flex-1 basis-36">
                <Select
                  id={ids.category}
                  value={activeCategory}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {categories.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <Field id={ids.age} label="Age group" className="flex-1 basis-36">
              <Select
                id={ids.age}
                value={activeAge}
                onChange={(event) => setAge(event.target.value)}
                disabled={!ages.length}
              >
                {ages.length ? (
                  ages.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))
                ) : (
                  <option value="">None set</option>
                )}
              </Select>
            </Field>
          </div>

          <p className="flex items-start gap-2 text-sm">
            <FlagIcon className="size-5 shrink-0 text-stone-400" />
            <span className="min-w-0 font-medium text-stone-900">
              <span className="sr-only">Saving under </span>
              {eventLabel}
            </span>
          </p>
        </div>

        <fieldset className="min-w-0">
          <legend className="text-sm font-medium text-stone-700">Position</legend>
          <div className="mt-2 grid grid-cols-3 gap-3">
            {PLACES.map((place) => {
              const on = position === place;
              const done = taken.has(place);
              return (
                <label key={place} className="relative block">
                  <input
                    type="radio"
                    name={`${uid}-place`}
                    value={place}
                    checked={on}
                    onChange={() => setPosition(place)}
                    className="peer sr-only"
                  />
                  <span
                    className={cx(
                      "pressable relative flex h-16 flex-col items-center justify-center gap-1 rounded-xl border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
                      on
                        ? "animate-pop border-stone-900 bg-stone-900 text-white shadow-sm"
                        : "border-stone-300 bg-white text-stone-900 hover:border-stone-400 hover:bg-stone-50",
                    )}
                  >
                    <span className="flex items-center gap-2 text-base font-semibold">
                      <MedalDot place={place} />
                      {placeLabel(place)}
                    </span>
                    <span className={cx("text-xs font-medium", on ? "text-stone-300" : "text-stone-500")}>
                      {pointsLabel(points[place])}
                    </span>
                    {/* Marks places already saved for this event, so a finished podium is obvious. */}
                    {done ? (
                      <>
                        <CheckCircleIcon
                          weight="fill"
                          className={cx(
                            "absolute top-1.5 right-1.5 size-4 animate-check-in",
                            on ? "text-emerald-400" : "text-emerald-600",
                          )}
                        />
                        <span className="sr-only">, already saved</span>
                      </>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          {existing ? (
            <Callout tone="warning" className="mt-3 animate-enter">
              {podiumDone ? (
                <>1st, 2nd and 3rd are saved for this event. Choose the next event before saving.</>
              ) : (
                <>
                  {placeLabel(position)} in this event is already saved for{" "}
                  <span className="font-medium">{existing.athleteName}</span>, {existing.district}.
                </>
              )}
            </Callout>
          ) : null}
        </fieldset>

        <div className="flex flex-col gap-4">
          <div>
            <Field id={ids.bib} label="Bib number" optional error={bibError} hint={bibHint}>
              <div className="flex gap-2">
                <input
                  ref={bibRef}
                  id={ids.bib}
                  className={fieldBase}
                  value={bib}
                  onChange={(event) => changeBib(event.target.value)}
                  onBlur={() => startLookup(false)}
                  onKeyDown={(event) => {
                    // Enter looks the bib up instead of saving or jumping fields.
                    if (event.key !== "Enter" || !lookupEnabled) return;
                    event.preventDefault();
                    event.stopPropagation();
                    startLookup(true);
                  }}
                  aria-invalid={bibError ? true : undefined}
                  aria-describedby={describedBy(ids.bib, bibError, bibHint)}
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint={lookupEnabled ? "search" : "next"}
                  maxLength={10}
                  placeholder="1042"
                />
                {lookupEnabled ? (
                  <button
                    type="button"
                    onClick={() => startLookup(true)}
                    aria-busy={lookup.kind === "loading" || undefined}
                    className={cx(button("secondary"), "shrink-0 px-4")}
                  >
                    {lookup.kind === "loading" ? (
                      <CircleNotchIcon className="size-5 animate-spin" />
                    ) : (
                      <MagnifyingGlassIcon className="size-5" />
                    )}
                    Find
                  </button>
                ) : null}
              </div>
            </Field>
            {lookupEnabled ? (
              <div aria-live="polite">
                <BibStatus
                  state={lookup}
                  events={options.events}
                  currentEventId={eventOption.id}
                  onPick={pick}
                  onChooseEvent={chooseEvent}
                  firstChoiceRef={firstChoiceRef}
                  firstEventRef={firstEventRef}
                />
              </div>
            ) : null}
          </div>

          <Field id={ids.name} label="Athlete name" error={shown.name}>
            <input
              ref={nameRef}
              id={ids.name}
              className={fieldBase}
              value={athleteName}
              onChange={(event) => {
                setAthleteName(event.target.value);
                typedDuring.current.name = true;
                if (confirm) setConfirm(null);
              }}
              aria-invalid={shown.name ? true : undefined}
              aria-describedby={describedBy(ids.name, shown.name)}
              aria-required="true"
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={80}
              placeholder="Full name"
            />
          </Field>

          <Field id={ids.district} label="District" error={shown.district}>
            <Select
              ref={districtRef}
              id={ids.district}
              value={activeDistrict}
              onChange={(event) => {
                setDistrict(event.target.value);
                typedDuring.current.district = true;
              }}
              aria-invalid={shown.district ? true : undefined}
              aria-describedby={describedBy(ids.district, shown.district)}
              aria-required="true"
              className={activeDistrict ? undefined : "text-stone-400"}
            >
              <option value="">Select district</option>
              {options.districts.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>

          {officials.length ? (
            <Field id={ids.by} label="Entered by" hint="Remembered on this phone">
              <Select
                id={ids.by}
                value={activeOfficial}
                onChange={(event) => setEnteredBy(event.target.value)}
                aria-describedby={describedBy(ids.by, "", "Remembered on this phone")}
                className={activeOfficial ? undefined : "text-stone-400"}
              >
                <option value="">Choose name</option>
                {officials.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            // No names to choose from: say why.
            <div className="flex min-w-0 flex-col gap-2">
              <p className="text-sm font-medium text-stone-700">Entered by</p>
              <p className="rounded-xl bg-stone-50 px-4 py-3 text-sm text-stone-600 ring-1 ring-stone-200">
                {noNamesHint(listsInfo.status)}
              </p>
            </div>
          )}

          {pinRequired ? (
            <Field id={ids.pin} label="Entry code" error={shown.pin}>
              <input
                ref={pinRef}
                id={ids.pin}
                className={fieldBase}
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                aria-invalid={shown.pin ? true : undefined}
                aria-describedby={describedBy(ids.pin, shown.pin)}
                aria-required="true"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="done"
                maxLength={20}
              />
            </Field>
          ) : null}
        </div>
      </div>

      <div className="sticky-action z-20 -mx-4 mt-3 flex flex-col gap-2 bg-white px-4 pt-3 sm:-mx-6 sm:px-6">
        <span
          aria-hidden="true"
          className={cx(
            "pointer-events-none absolute inset-0 shadow-bar transition-opacity",
            stuck ? "opacity-100" : "opacity-0",
          )}
        />
        <div role="status" aria-live="polite">
          {confirm ? (
            <Callout key={confirmKey} tone={confirm.tone} className="animate-enter">
              <p className="font-medium">{confirm.title}</p>
              <p className="mt-1 wrap-anywhere">{confirm.detail}</p>
            </Callout>
          ) : null}
        </div>
        {error ? (
          <Callout tone="error" role="alert" className="animate-enter">
            {error}
          </Callout>
        ) : null}
        <button
          ref={submitRef}
          type="submit"
          disabled={blocked}
          aria-busy={busy || undefined}
          className={cx(button("primary"), "w-full", busy && "cursor-wait")}
        >
          <span
            aria-hidden="true"
            className={cx(
              "absolute inset-0 bg-emerald-700 transition-opacity",
              saved && onSheet ? "opacity-100" : "opacity-0",
            )}
          />
          <span className="relative flex items-center gap-2">{buttonLabel}</span>
        </button>
      </div>
      <div ref={actionEnd} aria-hidden="true" />
      <p className="text-sm text-stone-500">The event stays. Place steps on to the next finisher.</p>
    </form>
  );
}

/**
 * Which athlete to fill in when a bib comes back. One athlete: that one. A
 * shared bib: the one whose gender matches the selected category, if exactly
 * one does. Otherwise null, and the official chooses.
 */
function chooseAthlete(athletes: RegisteredAthlete[], category: string) {
  if (athletes.length === 1) return 0;
  const wanted = genderFromText(category);
  const same = athletes.flatMap((athlete, index) => (wanted && athlete.gender === wanted ? [index] : []));
  return same.length === 1 ? same[0] : null;
}

/** Why Entered by has no names: the LIST tab has none, or the site can't read the tab yet. */
function noNamesHint(status: ListsInfo["status"]) {
  switch (status) {
    case "sheet":
      return "No names yet. Add them in column D (Entered By) of the LIST tab in the Google Sheet.";
    case "update-script":
      return "The names in column D (Entered By) of the LIST tab show here once the new Apps Script is deployed.";
    case "no-tab":
      return "The Google Sheet has no LIST tab. Add one with the names in column D (Entered By).";
    case "not-connected":
      return "Names come from column D (Entered By) of the LIST tab, and the Google Sheet can't be read right now.";
    default:
      // Before the first refresh.
      return "Names come from column D (Entered By) of the LIST tab in the Google Sheet.";
  }
}

/** A short tint on a field the lookup just filled. */
function flash(element: HTMLElement | null) {
  if (!element || typeof element.animate !== "function") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element.animate([{ backgroundColor: "#fbe3da" }, { backgroundColor: "#ffffff" }], { duration: 500, easing: "ease-out" });
}

type SegmentedProps = {
  name: string;
  options: string[];
  value: string;
  onChange: (next: string) => void;
};

/** Radio buttons drawn as a toggle. Same 48px height as the selects next to it; each option fills its share. */
function Segmented({ name, options, value, onChange }: SegmentedProps) {
  const count = Math.max(options.length, 1);
  const index = Math.max(0, options.indexOf(value));
  return (
    <div
      className="relative mt-2 grid rounded-xl bg-stone-100 inset-ring inset-ring-stone-200"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-1 left-1 rounded-lg bg-white shadow-sm ring-1 ring-stone-900/10 transition-transform"
        style={{
          width: `calc(${100 / count}% - 0.5rem)`,
          transform: index ? `translateX(calc(${index} * (100% + 0.5rem)))` : undefined,
        }}
      />
      {options.map((option) => (
        <label key={option} className="relative">
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
            className="peer sr-only"
          />
          <span
            className={cx(
              "pressable flex h-12 items-center justify-center rounded-xl px-1 text-base peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
              value === option ? "font-semibold text-stone-900" : "font-medium text-stone-500 hover:text-stone-900",
            )}
          >
            {option}
          </span>
        </label>
      ))}
    </div>
  );
}

function SavingDots() {
  return (
    <span aria-hidden="true" className="flex items-center gap-1">
      {[0, 1, 2].map((dot) => (
        <span
          key={dot}
          className="size-1 animate-breathe rounded-full bg-current"
          style={{ animationDelay: `${dot * 160}ms` }}
        />
      ))}
    </span>
  );
}
