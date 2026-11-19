"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  CaretDownIcon,
  EyeIcon,
  EyeSlashIcon,
  FlagIcon,
  HourglassMediumIcon,
  IconContext,
  LockSimpleIcon,
  MapPinIcon,
  PencilSimpleIcon,
  UserListIcon,
  UsersThreeIcon,
  WarningCircleIcon,
  type Icon,
} from "@phosphor-icons/react";
import { Callout, ICON_DEFAULTS, button, card, cx, fieldBase } from "@/components/ui";
import { refreshLists, useFormOptions, useListsInfo, type AgeOption, type ListsInfo } from "@/lib/form-options";
import { formatWhen } from "@/lib/standings";

type SectionId = "events" | "age-groups" | "districts" | "entered-by" | "categories";
const SECTION_IDS: SectionId[] = ["events", "age-groups", "districts", "entered-by", "categories"];

/** The LIST tab's columns, in order. */
const COLUMNS: [string, string][] = [
  ["A", "Events"],
  ["B", "Age Groups"],
  ["C", "Districts"],
  ["D", "Entered By"],
  ["E", "Categories"],
];

/**
 * Set for this tab once the password has been accepted by /api/settings-auth.
 * It keeps casual visitors off this page; it is not a login.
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

/** Settings page: password first, then the dropdown lists the form uses and where they come from. */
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

        {unlocked === null ? null : unlocked ? <ListsView focusOnOpen={justUnlocked} /> : <UnlockForm onUnlocked={unlock} />}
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
              Enter the password to see the lists. Entering results doesn&apos;t need it.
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

/** The lists the form uses, read-only, and how to change them in the LIST tab. Mounted once unlocked. */
function ListsView({ focusOnOpen }: { focusOnOpen: boolean }) {
  const options = useFormOptions();
  const info = useListsInfo();
  const [open, setOpen] = useState<SectionId[]>([]);
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  const check = useCallback(async () => {
    setChecking(true);
    setCheckError(false);
    try {
      await refreshLists();
    } catch {
      setCheckError(true);
    }
    setChecking(false);
  }, []);

  // The page reads the LIST tab when it opens, so what it shows is current.
  useEffect(() => {
    void check();
  }, [check]);

  // /settings#districts opens that section.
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

  function toggle(id: SectionId) {
    setOpen((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  const { events, categories, ageLists, districts, officials } = options;
  const status = describe(info, checking, checkError);
  const [masters, run] = ageLists;
  const oneAgeList = sameAges(masters.ages, run.ages);

  return (
    <main
      ref={mainRef}
      tabIndex={-1}
      aria-label="Dropdown lists"
      className="flex animate-rise-in flex-col gap-4 focus-visible:outline-none"
      style={{ animationDelay: "80ms" }}
    >
      <Callout tone={status.tone} role="status">
        <p className="font-medium">{status.title}</p>
        {status.detail.map((line) => (
          <p key={line} className="mt-1">
            {line}
          </p>
        ))}
        <button
          type="button"
          onClick={() => void check()}
          disabled={checking}
          aria-busy={checking || undefined}
          className={cx(button("secondary", "sm"), "mt-3 bg-white disabled:cursor-wait")}
        >
          <ArrowClockwiseIcon className={cx("size-4", checking && "animate-spin")} />
          {checking ? "Checking…" : "Check the sheet again"}
        </button>
      </Callout>

      <section aria-labelledby="how-title" className={card}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-stone-100 text-stone-700">
            <PencilSimpleIcon className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 id="how-title" className="text-lg font-semibold text-stone-900">
              Change a list in the sheet
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              Open the results spreadsheet in Google Sheets and go to the LIST tab. Row 1 holds the headings.
            </p>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {COLUMNS.map(([letter, heading]) => (
            <div key={letter} className="contents">
              <dt className="font-semibold text-stone-900 tabular-nums">Column {letter}</dt>
              <dd className="text-stone-600">{heading}</dd>
            </div>
          ))}
        </dl>
        <ul className="mt-4 flex list-disc flex-col gap-1 pl-5 text-sm text-stone-600 marker:text-stone-400">
          <li>To add an option, type it in the first empty cell of its column.</li>
          <li>To remove one, clear its cell. Empty cells are skipped.</li>
          <li>
            Phones pick up the change within 5 minutes, or straight away when the page is reloaded. Results already
            saved keep their names.
          </li>
        </ul>
      </section>

      <Section
        id="events"
        icon={FlagIcon}
        title="Events"
        summary={`${plural(events.length, "event")} · ${preview(events.map((item) => item.name))}`}
        open={open.includes("events")}
        onToggle={() => toggle("events")}
      >
        <Chips items={events.map((item) => item.name)} />
      </Section>

      <Section
        id="age-groups"
        icon={HourglassMediumIcon}
        title="Age groups"
        summary={
          oneAgeList
            ? `${plural(masters.ages.length, "age group")} · ${preview(masters.ages.map((age) => age.label))}`
            : `Masters ${masters.ages.length} · ${run.name} ${run.ages.length}`
        }
        open={open.includes("age-groups")}
        onToggle={() => toggle("age-groups")}
      >
        {oneAgeList ? (
          <Chips items={masters.ages.map(ageText)} />
        ) : (
          [masters, run].map((list) => (
            <div key={list.id} className="mt-4 first:mt-0">
              <h3 className="text-sm font-semibold text-stone-900">{list.name}</h3>
              <div className="mt-2">
                <Chips items={list.ages.map(ageText)} />
              </div>
            </div>
          ))
        )}
      </Section>

      <Section
        id="districts"
        icon={MapPinIcon}
        title="Districts"
        summary={`${plural(districts.length, "district")} · ${preview(districts)}`}
        open={open.includes("districts")}
        onToggle={() => toggle("districts")}
      >
        <Chips items={districts} />
      </Section>

      <Section
        id="entered-by"
        icon={UserListIcon}
        title="Entered by"
        summary={officials.length ? `${plural(officials.length, "name")} · ${preview(officials)}` : "No names yet"}
        open={open.includes("entered-by")}
        onToggle={() => toggle("entered-by")}
      >
        {officials.length ? (
          <Chips items={officials} />
        ) : (
          <p className="text-sm text-stone-500">No names yet. Add them in column D of the LIST tab.</p>
        )}
      </Section>

      <Section
        id="categories"
        icon={UsersThreeIcon}
        title="Categories"
        summary={preview(categories, 4)}
        open={open.includes("categories")}
        onToggle={() => toggle("categories")}
      >
        <Chips items={categories} />
        <p className="mt-3 text-sm text-stone-500">Up to three short names show as buttons on the form; more show as a dropdown.</p>
      </Section>

      <p className="text-sm text-stone-500">This tab stays unlocked until you tap Lock or close it.</p>
    </main>
  );
}

type Status = { tone: "success" | "warning" | "info"; title: string; detail: string[] };

/** What the status card says: where the lists come from, and what to do when it isn't the LIST tab. */
function describe(info: ListsInfo, checking: boolean, checkError: boolean): Status {
  const at = info.readAt ? formatWhen(new Date(info.readAt).toISOString()) : "";
  if (info.source === "sheet") {
    return { tone: "success", title: "Lists from the LIST tab", detail: [`Read from the Google Sheet${at ? ` at ${at}` : ""}.`] };
  }
  const inUse =
    info.source === "saved"
      ? `Using the copy of the LIST tab this phone saved${at ? ` at ${at}` : ""}.`
      : info.source === "phone"
        ? "Using the lists set on this phone before the LIST tab."
        : "Using the built-in lists.";
  if (checking && !info.status) return { tone: "info", title: "Reading the LIST tab…", detail: [inUse] };
  if (checkError) return { tone: "warning", title: "The site couldn't be reached", detail: ["Check the connection.", inUse] };
  if (info.status === "update-script") {
    return {
      tone: "warning",
      title: "Update the Apps Script to use the LIST tab",
      detail: [
        "The script in use doesn't send the LIST tab yet. Paste apps-script/Code.gs into Apps Script, then Deploy → Manage deployments → Edit → Version: New version → Deploy.",
        inUse,
      ],
    };
  }
  if (info.status === "no-tab") {
    return {
      tone: "warning",
      title: "The sheet has no LIST tab",
      detail: ["Add a tab named LIST, with Events, Age Groups, Districts, Entered By and Categories in row 1.", inUse],
    };
  }
  return {
    tone: "warning",
    title: "The sheet couldn't be read",
    detail: ["Google Sheets isn't connected, or didn't answer just now.", inUse],
  };
}

function ageText(age: AgeOption) {
  return age.only?.length ? `${age.label} (${age.only.join(", ")} only)` : age.label;
}

function sameAges(a: AgeOption[], b: AgeOption[]) {
  return a.length === b.length && a.every((age, index) => ageText(age) === ageText(b[index]));
}

/** Values as read-only chips. */
function Chips({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item} className="rounded-full bg-stone-100 px-3 py-1.5 text-sm text-stone-800 wrap-break-word">
          {item}
        </li>
      ))}
    </ul>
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

/** A card that opens to show its list. */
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

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function preview(values: string[], limit = 3) {
  const head = values.slice(0, limit).join(", ");
  return values.length > limit ? `${head}…` : head;
}
