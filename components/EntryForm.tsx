"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { CheckCircleIcon, CheckIcon, FlagIcon, PencilSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { DEFAULT_OPTIONS, agesFor, formatEvent, useFormOptions } from "@/lib/form-options";
import { pointsLabel, type PointTable } from "@/lib/points";
import { placeLabel } from "@/lib/standings";
import { FORMULA_RULE, looksLikeFormula } from "@/lib/text";
import type { EntryInput, Mode, Position, Result } from "@/lib/types";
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
  onSubmit: (entry: EntryInput) => Promise<void>;
};

type Confirmation = { tone: "success" | "warning"; title: string; detail: string };

export function EntryForm({ results, points, mode, ready, pinRequired, onSubmit }: Props) {
  const options = useFormOptions();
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
      setAttempted(false);
      setPosition((place) => (place === 3 ? 1 : ((place + 1) as Position)));
      setPhase("saved");
      if (savedTimer.current) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setPhase("idle"), 1400);
      nameRef.current?.focus();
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
          <Field id={ids.name} label="Athlete name" error={shown.name}>
            <input
              ref={nameRef}
              id={ids.name}
              className={fieldBase}
              value={athleteName}
              onChange={(event) => {
                setAthleteName(event.target.value);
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
              onChange={(event) => setDistrict(event.target.value)}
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

          <div className="flex flex-wrap gap-x-3 gap-y-4">
            <Field id={ids.bib} label="Bib" optional error={shown.bib} className="flex-1 basis-36">
              <input
                ref={bibRef}
                id={ids.bib}
                className={fieldBase}
                value={bib}
                onChange={(event) => setBib(event.target.value)}
                aria-invalid={shown.bib ? true : undefined}
                aria-describedby={describedBy(ids.bib, shown.bib)}
                inputMode="text"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={10}
                placeholder="1042"
              />
            </Field>
            {officials.length ? (
              <Field
                id={ids.by}
                label="Entered by"
                hint="Remembered on this phone"
                className="flex-1 basis-36"
              >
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
              // No names yet: the list is set up in Settings.
              <div className="flex min-w-0 flex-1 basis-36 flex-col gap-2">
                <p className="text-sm font-medium text-stone-700">Entered by</p>
                <Link href="/settings#entered-by" className={cx(button("secondary"), "w-full whitespace-nowrap")}>
                  <PlusIcon className="size-5" />
                  Add names
                </Link>
                <p className="text-xs text-stone-500">Names are listed in Settings</p>
              </div>
            )}
          </div>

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
