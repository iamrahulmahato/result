"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  CaretDownIcon,
  CheckIcon,
  EyeIcon,
  EyeSlashIcon,
  FlagIcon,
  HourglassMediumIcon,
  IconContext,
  LockSimpleIcon,
  MapPinIcon,
  UserListIcon,
  UsersThreeIcon,
  WarningCircleIcon,
  type Icon,
} from "@phosphor-icons/react";
import { ListEditor, type ListChange } from "@/components/ListEditor";
import { Callout, Field, ICON_DEFAULTS, Select, button, card, cx, fieldBase } from "@/components/ui";
import {
  AGE_LIST_IDS,
  AGE_LIST_NAMES,
  LIMITS,
  newEventId,
  resetOptions,
  saveOptions,
  useFormOptions,
  type AgeList,
  type AgeListId,
  type AgeOption,
  type FormOptions,
} from "@/lib/form-options";

type SectionId = "events" | "categories" | "age-groups" | "districts" | "entered-by";
const SECTION_IDS: SectionId[] = ["events", "categories", "age-groups", "districts", "entered-by"];

/**
 * Set for this tab once the password has been accepted by /api/settings-auth.
 * It stops casual changes to the lists; it is not a login, because the lists
 * themselves are stored on the phone.
 */
const UNLOCK_KEY = "jma.settings.unlocked";

function readUnlocked() {
  try {
    return window.sessionStorage.getItem(UNLOCK_KEY) === "1";
  } catch {
    return false;
  }
}

function writeUnlocked(on: boolean) {
  try {
    if (on) window.sessionStorage.setItem(UNLOCK_KEY, "1");
    else window.sessionStorage.removeItem(UNLOCK_KEY);
  } catch {
    // Storage blocked: the page stays unlocked only until it reloads.
  }
}

/** Settings page: password first, then the dropdown lists of the results form. */
export function SettingsDesk() {
  // null until this tab's lock state is read, so an unlocked tab doesn't flash the lock screen.
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [justUnlocked, setJustUnlocked] = useState(false);

  useEffect(() => {
    setUnlocked(readUnlocked());
  }, []);

  function unlock() {
    writeUnlocked(true);
    setJustUnlocked(true);
    setUnlocked(true);
  }

  function lock() {
    writeUnlocked(false);
    setJustUnlocked(false);
    setUnlocked(false);
  }

  return (
    <IconContext.Provider value={ICON_DEFAULTS}>
      <div className="mx-auto w-full max-w-xl px-4 pb-16 sm:px-6">
        <header className="animate-rise-in pt-4 pb-4 sm:pt-6 sm:pb-6">
          <div className="flex items-center justify-between gap-3">
            <Link
              href="/"
              className="pressable -ml-2 inline-flex h-11 items-center gap-2 rounded-xl px-2 text-sm font-medium text-stone-600 hover:text-stone-900"
            >
              <ArrowLeftIcon className="size-4" />
              Results desk
            </Link>
            {unlocked ? (
              <button type="button" onClick={lock} className={button("secondary", "sm")}>
                <LockSimpleIcon className="size-4" />
                Lock
              </button>
            ) : null}
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Settings</h1>
          <p className="mt-1 text-base text-stone-600">The dropdown lists on the results form.</p>
        </header>

        {unlocked === null ? null : unlocked ? (
          <SettingsEditor focusOnOpen={justUnlocked} />
        ) : (
          <UnlockForm onUnlocked={unlock} />
        )}
      </div>
    </IconContext.Provider>
  );
}

/** Asks for the Settings password and checks it on the server. */
function UnlockForm({ onUnlocked }: { onUnlocked: () => void }) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const uid = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checking) return;
    if (!password.trim()) {
      setError("Enter the password.");
      inputRef.current?.focus();
      return;
    }
    setChecking(true);
    setError("");
    let message: string;
    try {
      const response = await fetch("/api/settings-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (response.ok && data.ok) {
        onUnlocked();
        return;
      }
      message =
        data.error || (response.status === 401 ? "That password isn't right." : "Could not check the password. Try again.");
    } catch {
      message = "Could not check the password. Check the connection and try again.";
    }
    setChecking(false);
    setError(message);
    // Selected, so typing again replaces the wrong password.
    inputRef.current?.focus();
    inputRef.current?.select();
  }

  return (
    <main className="animate-rise-in" style={{ animationDelay: "80ms" }}>
      <form onSubmit={submit} noValidate aria-labelledby={`${uid}-title`} className={card}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-stone-100 text-stone-700">
            <LockSimpleIcon className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 id={`${uid}-title`} className="text-lg font-semibold text-stone-900">
              Settings are locked
            </h2>
            <p className="mt-1 text-sm text-stone-500">
              Enter the password to change the lists. Entering results doesn&apos;t need it.
            </p>
          </div>
        </div>

        <label htmlFor={`${uid}-password`} className="mt-6 block text-sm font-medium text-stone-700">
          Password
        </label>
        <div className="relative mt-2">
          <input
            ref={inputRef}
            id={`${uid}-password`}
            type={show ? "text" : "password"}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (error) setError("");
            }}
            autoFocus
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={200}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${uid}-error` : undefined}
            className={cx(fieldBase, "pr-12")}
          />
          <button
            type="button"
            onClick={() => setShow((value) => !value)}
            aria-label="Show password"
            aria-pressed={show}
            className="pressable absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-stone-500 hover:text-stone-900"
          >
            {show ? <EyeSlashIcon className="size-5" /> : <EyeIcon className="size-5" />}
          </button>
        </div>
        {error ? (
          <p
            id={`${uid}-error`}
            role="alert"
            className="mt-2 flex animate-enter items-start gap-2 text-sm text-red-700"
          >
            <WarningCircleIcon weight="fill" className="size-5 shrink-0" />
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          aria-busy={checking || undefined}
          className={cx(button("primary"), "mt-4 w-full", checking && "cursor-wait")}
        >
          {checking ? "Checking…" : "Unlock"}
        </button>
      </form>
    </main>
  );
}

/** The lists. Only mounted once this tab is unlocked. */
function SettingsEditor({ focusOnOpen }: { focusOnOpen: boolean }) {
  const options = useFormOptions();
  const [open, setOpen] = useState<SectionId[]>([]);
  const [storageError, setStorageError] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  // /settings#entered-by, linked from the results form, opens that section.
  useEffect(() => {
    const id = window.location.hash.slice(1) as SectionId;
    if (!SECTION_IDS.includes(id)) return;
    setOpen([id]);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
  }, []);

  // After the password is accepted, focus moves from the gone form to the lists.
  useEffect(() => {
    if (focusOnOpen) mainRef.current?.focus({ preventScroll: true });
  }, [focusOnOpen]);

  // The reset button asks for a second tap; the question lapses after a few seconds.
  useEffect(() => {
    if (!confirmReset) return;
    const timer = window.setTimeout(() => setConfirmReset(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  function commit(next: FormOptions) {
    const ok = saveOptions(next);
    setStorageError(!ok);
    if (ok) setResetDone(false);
    return ok;
  }

  function toggle(id: SectionId) {
    setOpen((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function reset() {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    const ok = resetOptions();
    setStorageError(!ok);
    setResetDone(ok);
  }

  const { events, categories, ageLists, districts, officials } = options;

  return (
    <main
      ref={mainRef}
      tabIndex={-1}
      aria-label="Dropdown lists"
      className="flex animate-rise-in flex-col gap-4 focus-visible:outline-none"
      style={{ animationDelay: "80ms" }}
    >
      <Callout tone="info">
        <p>Changes save on this phone right away and show on the form at once.</p>
        <p className="mt-1">
          Other phones keep their own lists. Results already saved keep the names they were saved with.
        </p>
        <p className="mt-1">This tab stays unlocked until you tap Lock or close it.</p>
      </Callout>

      {storageError ? (
        <Callout tone="error" role="alert" className="animate-enter">
          This browser didn&apos;t save the change. Allow site data for this page, or leave private browsing, then try
          again.
        </Callout>
      ) : null}

      <Section
        id="events"
        icon={FlagIcon}
        title="Events"
        summary={`${plural(events.length, "event")} · ${preview(events.map((item) => item.name))}`}
        open={open.includes("events")}
        onToggle={() => toggle("events")}
      >
        <Hint>Each event uses the Masters or the Great Jharkhand Run age groups. Tap an event to change it.</Hint>
        <ListEditor
          fieldLabel="Event name"
          addLabel="New event"
          addPlaceholder="Add an event, e.g. 1500m"
          items={events}
          keyOf={(item) => item.id}
          textOf={(item) => item.name}
          create={(name) => ({ id: newEventId(), name, ages: AGE_LIST_IDS[0] })}
          withText={(item, name) => ({ ...item, name })}
          metaOf={(item) => `${AGE_LIST_NAMES[item.ages]} age groups`}
          renderExtra={(draft, setDraft, prefix) => (
            <Field id={`${prefix}-ages`} label="Age groups">
              <Select
                id={`${prefix}-ages`}
                value={draft.ages}
                onChange={(event) => setDraft({ ...draft, ages: event.target.value as AgeListId })}
              >
                {AGE_LIST_IDS.map((id) => (
                  <option key={id} value={id}>
                    {AGE_LIST_NAMES[id]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          max={LIMITS.event}
          min={1}
          onChange={(next) => commit({ ...options, events: next })}
        />
      </Section>

      <Section
        id="categories"
        icon={UsersThreeIcon}
        title="Categories"
        summary={preview(categories, 4)}
        open={open.includes("categories")}
        onToggle={() => toggle("categories")}
      >
        <Hint>Up to three short names show as buttons on the form. More show as a dropdown.</Hint>
        <ListEditor
          fieldLabel="Category name"
          addLabel="New category"
          addPlaceholder="Add a category"
          items={categories}
          textOf={(name) => name}
          create={(name) => name}
          withText={(_, name) => name}
          max={LIMITS.category}
          min={1}
          onChange={(next, change) =>
            commit({ ...options, categories: next, ageLists: followCategory(ageLists, change) })
          }
        />
      </Section>

      <Section
        id="age-groups"
        icon={HourglassMediumIcon}
        title="Age groups"
        summary={ageLists.map((list) => `${list.name} ${list.ages.length}`).join(" · ")}
        open={open.includes("age-groups")}
        onToggle={() => toggle("age-groups")}
      >
        <Hint>Each event uses one of these lists. An age group can be limited to some categories.</Hint>
        {ageLists.map((list) => {
          const used = events.filter((item) => item.ages === list.id).length;
          return (
            <div key={list.id} className="mt-6 first-of-type:mt-4">
              <h3 className="text-base font-semibold text-stone-900">{list.name}</h3>
              <p className="text-sm text-stone-500">
                {used ? `Used by ${plural(used, "event")}` : "No event uses this list yet"}
              </p>
              <div className="mt-2">
                <ListEditor
                  fieldLabel="Age group"
                  addLabel={`New ${list.name} age group`}
                  addPlaceholder="Add an age group"
                  items={list.ages}
                  textOf={(age) => age.label}
                  create={(label) => ({ label })}
                  withText={(age, label) => ({ ...age, label })}
                  metaOf={(age) => offeredFor(age, categories)}
                  renderExtra={(draft, setDraft) => (
                    <OfferedFor categories={categories} value={draft} onChange={setDraft} />
                  )}
                  checkDraft={(draft) => (draft.only && draft.only.length === 0 ? "Choose at least one category." : "")}
                  max={LIMITS.age}
                  empty="No age groups. Events using this list save without one."
                  onChange={(next) =>
                    commit({
                      ...options,
                      ageLists: ageLists.map((item) => (item.id === list.id ? { ...item, ages: next } : item)),
                    })
                  }
                />
              </div>
            </div>
          );
        })}
      </Section>

      <Section
        id="districts"
        icon={MapPinIcon}
        title="Districts"
        summary={`${plural(districts.length, "district")} · ${preview(districts)}`}
        open={open.includes("districts")}
        onToggle={() => toggle("districts")}
      >
        <ListEditor
          fieldLabel="District name"
          addLabel="New district"
          addPlaceholder="Add a district"
          items={districts}
          textOf={(name) => name}
          create={(name) => name}
          withText={(_, name) => name}
          max={LIMITS.district}
          min={1}
          onChange={(next) => commit({ ...options, districts: next })}
        />
      </Section>

      <Section
        id="entered-by"
        icon={UserListIcon}
        title="Entered by"
        summary={officials.length ? `${plural(officials.length, "name")} · ${preview(officials)}` : "No names yet"}
        open={open.includes("entered-by")}
        onToggle={() => toggle("entered-by")}
      >
        <Hint>Officials who enter results. Each phone remembers the last name chosen.</Hint>
        <ListEditor
          fieldLabel="Name"
          addLabel="New name"
          addPlaceholder="Add a name"
          items={officials}
          textOf={(name) => name}
          create={(name) => name}
          withText={(_, name) => name}
          max={LIMITS.official}
          empty="No names yet."
          onChange={(next) => commit({ ...options, officials: next })}
        />
      </Section>

      <section aria-labelledby="reset-title" className={card}>
        <h2 id="reset-title" className="text-base font-semibold text-stone-900">
          Start over
        </h2>
        <p className="mt-1 text-sm text-stone-500">
          Puts every list back to the championship defaults and clears the Entered by names.
        </p>
        <button type="button" onClick={reset} className={cx(button("danger", "sm"), "mt-3")}>
          <ArrowCounterClockwiseIcon className="size-4" />
          {confirmReset ? "Tap again to reset" : "Reset all lists"}
        </button>
        <p role="status" className="mt-2 text-sm text-stone-500 empty:hidden">
          {resetDone ? "Lists are back to the defaults." : ""}
        </p>
      </section>
    </main>
  );
}

type SectionProps = {
  id: SectionId;
  icon: Icon;
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
};

/** A card that opens to show its list. Closed cards keep their state. */
function Section({ id, icon: Glyph, title, summary, open, onToggle, children }: SectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cx(card, "scroll-mt-4")}>
      <h2 id={`${id}-title`}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`${id}-body`}
          className="pressable flex w-full items-center gap-3 rounded-xl text-left"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-stone-100 text-stone-700">
            <Glyph className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold text-stone-900">{title}</span>
            <span className="block truncate text-sm text-stone-500">{summary}</span>
          </span>
          <CaretDownIcon
            className={cx("size-5 shrink-0 text-stone-400 transition-transform", open && "rotate-180")}
          />
        </button>
      </h2>
      <div id={`${id}-body`} hidden={!open} className={cx("mt-4", open && "animate-enter")}>
        {children}
      </div>
    </section>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-sm text-stone-500">{children}</p>;
}

/** Toggle chips for the categories an age group is offered for. */
function OfferedFor({
  categories,
  value,
  onChange,
}: {
  categories: string[];
  value: AgeOption;
  onChange: (next: AgeOption) => void;
}) {
  const chosen = value.only ?? categories;

  function flip(name: string) {
    const next = chosen.includes(name) ? chosen.filter((item) => item !== name) : [...chosen, name];
    const ordered = categories.filter((item) => next.includes(item));
    // Every category ticked means "all", which also covers categories added later.
    onChange(ordered.length === categories.length ? { label: value.label } : { label: value.label, only: ordered });
  }

  return (
    <fieldset>
      <legend className="text-sm font-medium text-stone-700">Offered for</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {categories.map((name) => {
          const on = chosen.includes(name);
          return (
            <label key={name} className="relative inline-flex">
              <input type="checkbox" checked={on} onChange={() => flip(name)} className="peer sr-only" />
              <span
                className={cx(
                  "pressable inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
                  on
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-300 bg-white text-stone-600 hover:border-stone-400",
                )}
              >
                {on ? <CheckIcon className="size-4" /> : null}
                {name}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Renaming or removing a category updates the age groups limited to it. */
function followCategory(lists: AgeList[], change: ListChange<string>): AgeList[] {
  if (change.type !== "update" && change.type !== "remove") return lists;
  const from = change.type === "update" ? change.before : change.item;
  const to = change.type === "update" ? change.after : null;
  if (from === to) return lists;
  return lists.map((list) => ({
    ...list,
    ages: list.ages.map((age) => {
      if (!age.only?.includes(from)) return age;
      const only =
        to === null ? age.only.filter((name) => name !== from) : age.only.map((name) => (name === from ? to : name));
      return { ...age, only };
    }),
  }));
}

function offeredFor(age: AgeOption, categories: string[]) {
  if (!age.only) return null;
  const names = age.only.filter((name) => categories.includes(name));
  return names.length ? `${names.join(", ")} only` : "Not offered for any category";
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function preview(values: string[], limit = 3) {
  const head = values.slice(0, limit).join(", ");
  return values.length > limit ? `${head}…` : head;
}
