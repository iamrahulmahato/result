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
  bandLabel,
  categoryForGender,
  eventFor,
  genderFromText,
  matchDistrict,
  parseBand,
  registeredBand,
  registeredEvents,
} from "@/lib/match";
import { pointsLabel, type PointTable } from "@/lib/points";
import { placeLabel } from "@/lib/standings";
import { FORMULA_RULE, looksLikeFormula } from "@/lib/text";
import type { EntryInput, Mode, Position, RegisteredAthlete, Result } from "@/lib/types";
import { useBibLookup, type LookupReply } from "@/lib/use-bib-lookup";
import type { OutboxItem } from "@/lib/use-outbox";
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

/**
 * Options a bib lookup added to the dropdowns because the LIST tab doesn't
 * have them: built-in events (by id) and districts, and age groups per event.
 * Kept for this tab, with the draft.
 */
type Extras = { events: string[]; districts: string[]; ages: Record<string, string[]> };
const NO_EXTRAS: Extras = { events: [], districts: [], ages: {} };

type Props = {
  results: Result[];
  /** Points for each place, from the sheet's Config tab when connected. */
  points: PointTable;
  mode: Mode | null;
  ready: boolean;
  pinRequired: boolean;
  /** Shows Find next to the bib, which fills the athlete in from the participant list. */
  lookupEnabled: boolean;
  /** A result may be saved without a district (it then counts for no district). */
  districtOptional: boolean;
  /** This phone's saves that the sheet hasn't confirmed yet. */
  outbox: OutboxItem[];
  /** Whether the sheet has the save with this key. */
  wasSaved: (key: string) => boolean;
  /**
   * Queues a save and returns its key. It doesn't wait for the sheet.
   * allowTaken: the official could see the place was already taken.
   */
  onSubmit: (entry: EntryInput, allowTaken: boolean) => string;
  onRetry: (key: string) => void;
  onSaveAnyway: (key: string) => void;
  onRemove: (key: string) => void;
};

/** The last result saved from this form, for the message under the button. */
type Confirmation = { key: string; name: string; detail: string };

export function EntryForm({
  results,
  points,
  mode,
  ready,
  pinRequired,
  lookupEnabled,
  districtOptional,
  outbox,
  wasSaved,
  onSubmit,
  onRetry,
  onSaveAnyway,
  onRemove,
}: Props) {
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
  /** "saved": the sheet just confirmed the last save, shown on the button for a moment. */
  const [phase, setPhase] = useState<"idle" | "saved">("idle");
  const [attempted, setAttempted] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [confirmKey, setConfirmKey] = useState(0);
  const [stuck, setStuck] = useState(false);
  const [extras, setExtras] = useState<Extras>(NO_EXTRAS);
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

  // The lists can change in the LIST tab at any time. A choice that is no longer
  // in its list falls back to the first option (or to "not chosen" for district
  // and Entered by) instead of being saved. Options a lookup added stay listed.
  const events = withBuiltInEvents(options.events, extras.events);
  /** Every event the lookup can recognise: the form's, then built-in ones the LIST tab lacks. */
  const knownEvents = withBuiltInEvents(options.events);
  const districts = withExtra(options.districts, extras.districts);
  const eventOption = events.find((item) => item.id === eventId) ?? events[0];
  const categories = options.categories;
  const activeCategory = categories.includes(category) ? category : categories[0];
  const ages = ageList(eventOption, activeCategory);
  const activeAge = ages.includes(age) ? age : (ages[0] ?? "");
  const eventLabel = formatEvent(eventOption.name, activeCategory, activeAge);
  const activeDistrict = districts.includes(district) ? district : "";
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
  // Nothing typed for the next result yet. The button then shows how the last save is doing.
  const pristine = !athleteName.trim() && !bib.trim() && !district;
  const sending = outbox.some((item) => item.status === "sending");
  const showSaving = sending && pristine;
  const saved = phase === "saved" && pristine;
  const confirmItem = confirm ? outbox.find((item) => item.key === confirm.key) : undefined;
  /** How the last save from this form is doing: sending, failed, taken, saved, or gone (removed). */
  const confirmState = !confirm ? null : confirmItem ? confirmItem.status : wasSaved(confirm.key) ? "saved" : "gone";
  // The newest save that didn't go through. Others are marked in the results list.
  const unsent = outbox.filter((item) => item.status !== "sending");
  const problem = unsent.at(-1) ?? null;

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
    district: activeDistrict || districtOptional ? "" : "Choose the athlete's district.",
    bib: !trimmedBib || BIB_PATTERN.test(trimmedBib) ? "" : "Use letters, numbers and hyphens only.",
    pin: !pinRequired || pin.trim() ? "" : "Enter the entry code.",
  };
  const valid = !problems.name && !problems.district && !problems.bib && !problems.pin;
  const shown = attempted ? problems : NO_PROBLEMS;
  const bibHint =
    lookupEnabled && lookup.kind === "idle"
      ? "Find fills in name, district, age group and event for the category above."
      : undefined;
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
          extras?: unknown;
        };
        const savedEvent = draft.eventId ?? draft.disciplineId;
        const savedCategory = draft.category ?? draft.gender;
        setExtras(cleanExtras(draft.extras));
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
      JSON.stringify({ eventId: eventOption.id, category: activeCategory, age: activeAge, position, extras }),
    );
    localStorage.setItem("jma.official", enteredBy);
    sessionStorage.setItem("jma.pin", pin);
  }, [hydrated, eventOption.id, activeCategory, activeAge, position, enteredBy, pin, extras]);

  useEffect(() => {
    return () => {
      if (savedTimer.current) window.clearTimeout(savedTimer.current);
    };
  }, []);

  // The sheet confirmed the last save: "Saved" on the button for a moment, if nothing new is typed yet.
  const lastConfirmState = useRef<string | null>(null);
  useEffect(() => {
    const before = lastConfirmState.current;
    lastConfirmState.current = confirmState;
    if (before !== "sending" || confirmState !== "saved") return;
    setPhase("saved");
    if (savedTimer.current) window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setPhase("idle"), 1400);
  }, [confirmState]);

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
  useEffect(() => {
    if (lookup.kind !== "found") return;
    if (focusChoice.current && lookup.picked === null) {
      focusChoice.current = false;
      firstChoiceRef.current?.focus();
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
    matchAthlete(reply.bib, reply.athletes, activeCategory, { explicit, keepTyped: true });
  }

  /**
   * Shows and fills in only the athletes with this bib in `category`: Men
   * shows the man, Women the woman, never one of the other category. Nobody
   * in it: "Not found — enter manually", and the fields are left for typing.
   * More than one: the official chooses. A category that isn't Men or Women
   * (such as All) shows everyone. `all` is everyone with the bib, kept so that
   * switching Men/Women matches again without a new lookup.
   */
  function matchAthlete(
    bibKey: string,
    all: RegisteredAthlete[],
    category: string,
    { explicit, keepTyped }: { explicit: boolean; keepTyped: boolean },
  ) {
    const athletes = athletesFor(all, category);
    if (!athletes.length) {
      clearAutoFill();
      setLookup({ kind: "no-match", bib: bibKey, all, category });
      // Straight on to typing the name.
      if (explicit) nameRef.current?.focus();
      return;
    }
    if (athletes.length > 1) {
      clearAutoFill();
      setLookup({ kind: "found", bib: bibKey, all, athletes, picked: null, report: null });
      focusChoice.current = explicit;
      return;
    }
    const [athlete] = athletes;
    // With All (neither Men nor Women chosen), the result goes under the athlete's own category.
    const fillCategory = genderFromText(category)
      ? category
      : (categoryForGender(athlete.gender, categories) ?? category);
    const report = fill(athlete, { category: fillCategory, keepTyped, explicit });
    setLookup({ kind: "found", bib: bibKey, all, athletes, picked: 0, report });
  }

  /**
   * Men or Women was chosen. A bib already looked up is matched again from the
   * same answer, without asking the server, so the form never keeps an athlete
   * of the other category.
   */
  function chooseCategory(next: string) {
    setCategory(next);
    if (next === activeCategory) return;
    if (lookup.kind !== "found" && lookup.kind !== "no-match") return;
    matchAthlete(lookup.bib, lookup.all, next, { explicit: false, keepTyped: false });
  }

  /** The official chose one of the athletes shown for the bib: the category becomes theirs. */
  function pick(index: number) {
    if (lookup.kind !== "found") return;
    const athlete = lookup.athletes[index];
    if (!athlete) return;
    const category = categoryForGender(athlete.gender, categories) ?? activeCategory;
    const report = fill(athlete, { category, keepTyped: false, explicit: true });
    setLookup({ ...lookup, picked: index, report });
  }

  /** An event's age groups for a category, with any a lookup added. */
  function ageList(event: EventOption, inCategory: string) {
    return withExtra(agesFor(options, event, inCategory), extras.ages[event.id]);
  }

  /** Puts an option the LIST tab lacks into a dropdown, for this tab. Ages are per event. */
  function addExtra(kind: "events" | "districts" | "ages", value: string, eventId = "") {
    setExtras((current) => {
      if (kind === "ages") {
        const list = current.ages[eventId] ?? [];
        return list.includes(value) ? current : { ...current, ages: { ...current.ages, [eventId]: [...list, value] } };
      }
      return current[kind].includes(value) ? current : { ...current, [kind]: [...current[kind], value] };
    });
  }

  /**
   * The age group to save under for an athlete in an event and category: the
   * registered one when the event has it (or one band that holds it). If the
   * list doesn't have it, it is added. With no registered group: the one
   * selected now, else the event's first.
   */
  function ageFor(athlete: RegisteredAthlete, event: EventOption, inCategory: string) {
    const list = ageList(event, inCategory);
    const band = registeredBand(athlete, event);
    const fit = ageGroupFor(band, list);
    if (fit) return fit;
    // A group ("12–18", "85+"), not a single age.
    if (band && band.lo !== band.hi) {
      const label = bandLabel(band);
      addExtra("ages", label, event.id);
      return label;
    }
    return list.includes(activeAge) ? activeAge : (list[0] ?? "");
  }

  /** A registered event was tapped: save under it, with the athlete's age group for it. */
  function chooseEvent(eventId: string) {
    const event = knownEvents.find((item) => item.id === eventId);
    if (!event) return;
    if (!events.some((item) => item.id === event.id)) addExtra("events", event.id);
    setEventId(event.id);
    if (lookup.kind !== "found" || lookup.picked === null || !lookup.report) return;
    const athlete = lookup.athletes[lookup.picked];
    const nextAge = ageFor(athlete, event, activeCategory);
    setAge(nextAge);
    const changed = event.id !== eventOption.id || nextAge !== activeAge;
    setLookup({
      ...lookup,
      report: {
        ...lookup.report,
        savingUnder: changed ? formatEvent(event.name, activeCategory, nextAge) : lookup.report.savingUnder,
      },
    });
  }

  /**
   * Fills name, district, event and age group from the participant list, for
   * the athlete in `category`. A district, event or age group the LIST tab
   * doesn't have is added to its dropdown and selected, as long as it is one
   * the form knows (a Jharkhand district, a meet event, an age group). What the
   * participant list doesn't have is left blank, without a warning. The event
   * changes only when it's clear: the selected one stays if the athlete is
   * registered for it, otherwise their only registered event is chosen. Every
   * field stays editable.
   */
  function fill(
    athlete: RegisteredAthlete,
    {
      category,
      keepTyped,
      explicit,
    }: { category: string; keepTyped: boolean; explicit: boolean },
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

    let match = matchDistrict(athlete.district, districts);
    // Not in the LIST tab: one of Jharkhand's districts is added to the list.
    if (match.status === "unmatched") {
      const known = matchDistrict(athlete.district, DEFAULT_OPTIONS.districts);
      if (known.status === "matched") match = known;
    }
    let chosen = activeDistrict;
    if (!keepDistrict) {
      if (match.status === "matched") {
        chosen = match.value;
        next.district = match.value;
        if (!districts.includes(match.value)) addExtra("districts", match.value);
        setDistrict(match.value);
        flash(districtRef.current);
      } else if (previous.district !== undefined && district === previous.district) {
        chosen = "";
        setDistrict("");
      }
    }
    autoFilled.current = next;

    // The category the official chose (or the one of the athlete they picked).
    const nextCategory = category;

    // Event: the selected one if the athlete is registered for it, else their
    // only one, added to the list when the LIST tab doesn't have it.
    const registered = registeredEvents(athlete, knownEvents);
    const keepEvent = !registered.length || registered.some((event) => event.id === eventOption.id);
    const nextEvent = keepEvent || registered.length > 1 ? eventOption : registered[0];
    if (!events.some((event) => event.id === nextEvent.id)) addExtra("events", nextEvent.id);

    // Age group from the registration, for that event and category.
    const nextAge = ageFor(athlete, nextEvent, nextCategory);

    // Set all three together: the age shown is worked out from these, so setting
    // only the ones that changed could leave a stale age behind.
    setCategory(nextCategory);
    setEventId(nextEvent.id);
    setAge(nextAge);
    const changed = nextCategory !== activeCategory || nextEvent.id !== eventOption.id || nextAge !== activeAge;

    if (explicit) {
      // On to whatever still needs typing, or to Save when nothing does.
      const nextField = !name.trim()
        ? nameRef.current
        : !chosen && !districtOptional
          ? districtRef.current
          : submitRef.current;
      nextField?.focus();
    }

    return {
      districtText: athlete.district,
      district: match,
      keptName: keepName && Boolean(athlete.name) && athlete.name !== athleteName.trim(),
      keptDistrict: keepDistrict && match.status === "matched" && match.value !== activeDistrict,
      savingUnder: changed ? formatEvent(nextEvent.name, nextCategory, nextAge) : null,
    };
  }

  function firstProblemField() {
    if (problems.name) return nameRef.current;
    if (problems.district) return districtRef.current;
    if (problems.bib) return bibRef.current;
    if (problems.pin) return pinRef.current;
    return null;
  }

  /**
   * Save: the result goes into the list and the points at once, and to the
   * sheet in the background. The form is ready for the next finisher straight
   * away; the event, category and age group stay.
   */
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked) return;
    // A second tap right after Save, with nothing new typed: that result is already on its way.
    if (showSaving || saved) return;
    if (!valid) {
      setAttempted(true);
      firstProblemField()?.focus();
      return;
    }
    // With the "already saved" warning showing, the official chose to save this place anyway.
    const key = onSubmit(
      {
        event: eventLabel,
        position,
        athleteName: trimmedName,
        district: activeDistrict,
        bib: trimmedBib,
        enteredBy: activeOfficial,
        pin,
      },
      Boolean(existing),
    );
    setConfirm({
      key,
      name: trimmedName,
      detail: [trimmedName, placeLabel(position), activeDistrict, pointsLabel(points[position])].filter(Boolean).join(" · "),
    });
    setConfirmKey((count) => count + 1);
    setAthleteName("");
    setBib("");
    setDistrict("");
    bibLookup.cancel();
    setLookup({ kind: "idle" });
    autoFilled.current = {};
    setAttempted(false);
    setPosition((place) => (place === 3 ? 1 : ((place + 1) as Position)));
    setPhase("idle");
    // The next finisher starts from the bib when it can fill in the rest.
    (lookupEnabled ? bibRef : nameRef).current?.focus();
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

  // The button only shows "Saving…" until something is typed for the next result; then it saves that one.
  let buttonLabel: ReactNode;
  if (!ready) buttonLabel = "Loading…";
  else if (mode === "unconfigured") buttonLabel = "Sheet not connected";
  else if (showSaving) buttonLabel = <>Saving<SavingDots /></>;
  else if (saved)
    buttonLabel = (
      <>
        <CheckIcon key={confirmKey} className="size-5 animate-check-in" />
        {onSheet ? "Saved" : "Saved here"}
      </>
    );
  else buttonLabel = `Save ${placeLabel(position)} place`;

  let confirmTitle = "";
  if (confirmState === "sending") confirmTitle = "Added to results";
  else if (confirmState === "saved") confirmTitle = onSheet ? "Saved to the sheet" : "Saved on this computer only";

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
          {/* 1. Men or Women first: the bib lookup fills in an athlete of this category only. */}
          {/* Up to three short categories fit as a toggle. Longer lists use a dropdown. */}
          {segmentedCategory ? (
            <fieldset className="min-w-0">
              <legend className="text-sm font-medium text-stone-700">Category</legend>
              <Segmented
                name={`${uid}-category`}
                options={categories}
                value={activeCategory}
                onChange={chooseCategory}
              />
            </fieldset>
          ) : (
            <Field id={ids.category} label="Category">
              <Select
                id={ids.category}
                value={activeCategory}
                onChange={(event) => chooseCategory(event.target.value)}
              >
                {categories.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {/* 2. The bib, straight under the category, so it can be typed without scrolling. */}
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
                  events={knownEvents}
                  currentEventId={eventOption.id}
                  onPick={pick}
                  onChooseEvent={chooseEvent}
                  firstChoiceRef={firstChoiceRef}
                />
              </div>
            ) : null}
          </div>

          {/* 3. What the lookup fills in. Typed by hand when there's no bib, or no match. */}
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

          <Field id={ids.district} label="District" optional={districtOptional} error={shown.district}>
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
              aria-required={districtOptional ? undefined : "true"}
              className={activeDistrict ? undefined : "text-stone-400"}
            >
              <option value="">Select district</option>
              {districts.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>

          <Field id={ids.age} label="Age group">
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

          <Field id={ids.event} label="Event">
            <Select id={ids.event} value={eventOption.id} onChange={(event) => setEventId(event.target.value)}>
              {events.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>

          <p className="flex items-start gap-2 text-sm">
            <FlagIcon className="size-5 shrink-0 text-stone-400" />
            <span className="min-w-0 font-medium text-stone-900">
              <span className="sr-only">Saving under </span>
              {eventLabel}
            </span>
          </p>
        </div>

        {/* 4. The place. */}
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
                  <span className="font-medium">{existing.athleteName}</span>
                  {existing.district ? `, ${existing.district}` : ""}.
                </>
              )}
            </Callout>
          ) : null}
        </fieldset>

        {/* 5. Entered by; Save is right below. */}
        <div className="flex flex-col gap-4">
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
          {confirm && confirmTitle && !problem ? (
            <Callout
              key={confirmKey}
              tone={confirmState === "saved" && !onSheet ? "warning" : "success"}
              className="animate-enter"
            >
              <p className="font-medium">{confirmTitle}</p>
              <p className="mt-1 wrap-anywhere">
                {confirmState === "saved" && !onSheet ? `${confirm.name} is not in the Google Sheet yet.` : confirm.detail}
              </p>
            </Callout>
          ) : null}
        </div>
        {problem ? (
          <UnsentCallout
            key={problem.key}
            item={problem}
            others={unsent.length - 1}
            onRetry={onRetry}
            onSaveAnyway={onSaveAnyway}
            onRemove={onRemove}
          />
        ) : null}
        <button
          ref={submitRef}
          type="submit"
          disabled={blocked}
          aria-busy={showSaving || undefined}
          className={cx(button("primary"), "w-full")}
        >
          <span
            aria-hidden="true"
            className={cx(
              "absolute inset-0 bg-emerald-700 transition-opacity",
              saved && !showSaving && onSheet ? "opacity-100" : "opacity-0",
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

type UnsentProps = {
  item: OutboxItem;
  /** How many other saves from this phone didn't go through. */
  others: number;
  onRetry: (key: string) => void;
  onSaveAnyway: (key: string) => void;
  onRemove: (key: string) => void;
};

/** A save the sheet didn't take: why, and what to do. The same row is marked in the results list. */
function UnsentCallout({ item, others, onRetry, onSaveAnyway, onRemove }: UnsentProps) {
  const { athleteName, district, event, position } = item.entry;
  const place = placeLabel(position);
  const taken = item.status === "taken" ? item.taken : null;
  return (
    <Callout tone={taken ? "warning" : "error"} role="alert" className="animate-enter">
      <p className="font-medium">{taken ? `${place} place is already taken` : "Not saved to the sheet"}</p>
      <p className="mt-1 wrap-anywhere">
        {taken ? (
          <>
            {taken.athleteName}
            {taken.district ? ` (${taken.district})` : ""} is already saved as {place} in {event}. {athleteName}{" "}
            wasn&apos;t saved.
          </>
        ) : (
          <>
            {[athleteName, place, district].filter(Boolean).join(" · ")}. {item.error || "The sheet didn't answer."}
          </>
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {taken ? (
          <button
            type="button"
            onClick={() => onSaveAnyway(item.key)}
            aria-label={`Save anyway: ${athleteName}`}
            className={cx(button("secondary", "sm"), "bg-white")}
          >
            Save anyway
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onRetry(item.key)}
            aria-label={`Retry saving ${athleteName}`}
            className={cx(button("secondary", "sm"), "bg-white")}
          >
            Retry
          </button>
        )}
        <button
          type="button"
          onClick={() => onRemove(item.key)}
          aria-label={`Remove ${athleteName}`}
          className={cx(button("secondary", "sm"), "bg-white")}
        >
          Remove
        </button>
      </div>
      {others > 0 ? (
        <p className="mt-2">
          {others === 1 ? "1 more result isn't saved." : `${others} more results aren't saved.`} They&apos;re marked in
          Results.
        </p>
      ) : null}
    </Callout>
  );
}

/**
 * The athletes with a bib to show for the selected category. Men: only those
 * listed as men. Women: only women. An athlete with no gender in the
 * participant list can't be ruled out, so is shown when nobody of the selected
 * gender has the bib. A category that isn't Men or Women (such as All) shows
 * everyone.
 */
function athletesFor(athletes: RegisteredAthlete[], category: string) {
  const wanted = genderFromText(category);
  if (!wanted) return athletes;
  const same = athletes.filter((athlete) => athlete.gender === wanted);
  return same.length ? same : athletes.filter((athlete) => !athlete.gender);
}

/** `list`, then the built-in events it lacks: all of them, or only those with an id in `ids`. */
function withBuiltInEvents(list: EventOption[], ids?: string[]) {
  if (ids && !ids.length) return list;
  const missing = DEFAULT_OPTIONS.events.filter(
    (event) =>
      (!ids || ids.includes(event.id)) &&
      !list.some((item) => item.id === event.id) &&
      // The same event under another name ("5 km Run") counts as there.
      !eventFor(event.name, list),
  );
  return missing.length ? [...list, ...missing] : list;
}

/** `list`, then the entries of `extra` it doesn't have. */
function withExtra(list: string[], extra: string[] | undefined) {
  const missing = extra?.filter((item) => !list.includes(item)) ?? [];
  return missing.length ? [...list, ...missing] : list;
}

/** Added options from a saved draft, keeping only what a lookup could have added. */
function cleanExtras(value: unknown): Extras {
  if (!value || typeof value !== "object") return NO_EXTRAS;
  const raw = value as Record<string, unknown>;
  const strings = (items: unknown) =>
    Array.isArray(items) ? items.filter((item): item is string => typeof item === "string") : [];
  const ages: Record<string, string[]> = {};
  if (raw.ages && typeof raw.ages === "object") {
    for (const [eventId, labels] of Object.entries(raw.ages as Record<string, unknown>)) {
      const valid = strings(labels).filter((label) => label.length <= 12 && parseBand(label) !== null);
      if (valid.length) ages[eventId] = valid.slice(0, 20);
    }
  }
  return {
    events: strings(raw.events).filter((id) => DEFAULT_OPTIONS.events.some((event) => event.id === id)),
    districts: strings(raw.districts).filter((name) => DEFAULT_OPTIONS.districts.includes(name)),
    ages,
  };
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
