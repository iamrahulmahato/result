"use client";

import { useId, useMemo, useRef, useState } from "react";
import { FlagCheckeredIcon, ListBulletsIcon, MagnifyingGlassIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react";
import { formatWhen, placeLabel } from "@/lib/standings";
import type { ShownRow } from "@/lib/use-outbox";
import { useReveal } from "@/lib/use-reveal";
import { CardHeader, EmptyState, MedalBadge, SkeletonRows, button, card, cx, fieldBase } from "@/components/ui";

type LinkState = "live" | "local" | "down";

/** Events shown before "Show more". Keeps the page short on phones. */
const PAGE = 6;

/** What to do with a save from this phone that didn't go through. */
type RowActions = {
  onRetry: (key: string) => void;
  onSaveAnyway: (key: string) => void;
  onRemove: (key: string) => void;
};

type Props = RowActions & {
  results: ShownRow[];
  fresh: Set<string>;
  link: LinkState;
  updatedAt: string;
  ready: boolean;
};

type EventGroup = {
  event: string;
  discipline: string;
  category: string;
  /** Newest row in the group. Its time is shown on the event heading. */
  latest: ShownRow;
  /** Podium order: 1st, 2nd, 3rd. */
  rows: ShownRow[];
};

export function ResultsList({ results, fresh, link, updatedAt, ready, ...actions }: Props) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const searchRef = useRef<HTMLInputElement>(null);
  const reveal = useReveal<HTMLElement>();
  const uid = useId();
  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!needle) return results;
    return results.filter((row) =>
      `${row.athleteName} ${row.district} ${row.event} ${row.bib}`.toLowerCase().includes(needle),
    );
  }, [needle, results]);
  const groups = useMemo(() => groupByEvent(shown), [shown]);
  const visible = groups.slice(0, limit);
  const remaining = groups.length - visible.length;
  const nextPage = Math.min(PAGE, remaining);

  function search(value: string) {
    setQuery(value);
    setLimit(PAGE);
  }

  function clearSearch() {
    search("");
    searchRef.current?.focus();
  }

  const count = !ready
    ? "Loading results…"
    : needle
      ? `${shown.length} of ${plural(results.length, "result")}`
      : results.length
        ? `${plural(results.length, "result")} in ${plural(groups.length, "event")}`
        : "0 results recorded";

  return (
    <section
      id="results"
      ref={reveal}
      aria-labelledby={`${uid}-title`}
      className={cx(card, "scroll-below-nav")}
    >
      <CardHeader
        id={`${uid}-title`}
        icon={ListBulletsIcon}
        title="Results"
        aside={<LiveStatus link={link} updatedAt={updatedAt} />}
      />

      <div className="relative mt-4">
        <label htmlFor={`${uid}-search`} className="sr-only">
          Search results
        </label>
        <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-stone-400" />
        <input
          ref={searchRef}
          id={`${uid}-search`}
          type="search"
          value={query}
          onChange={(event) => search(event.target.value)}
          placeholder="Name, district, event or bib"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className={cx(fieldBase, "pl-12", query ? "pr-12" : undefined)}
        />
        {query ? (
          <button
            type="button"
            onClick={clearSearch}
            aria-label="Clear search"
            className="pressable absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-stone-500 hover:text-stone-900"
          >
            <XIcon className="size-5" />
          </button>
        ) : null}
      </div>

      <p className="mt-3 text-sm text-stone-500" aria-live="polite">
        {count}
      </p>

      {!ready ? (
        <SkeletonRows rows={3} />
      ) : results.length === 0 ? (
        <EmptyState icon={FlagCheckeredIcon} title="No results yet">
          The first result you save shows up here, on every phone with this page open.
        </EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={MagnifyingGlassIcon}
          title="No matches"
          action={
            <button type="button" onClick={clearSearch} className={button("secondary", "sm")}>
              Clear search
            </button>
          }
        >
          Nothing matches “{query.trim()}”. Try a name, a district, an event or a bib number.
        </EmptyState>
      ) : (
        <>
          {/* One block per event, the event with the latest save on top. */}
          <ul className="mt-1 flex flex-col divide-y divide-stone-100">
            {visible.map((group) => {
              const isNew = group.rows.every((row) => fresh.has(row.id));
              return (
                <EventBlock key={group.event} group={group} fresh={fresh} isNew={isNew} actions={actions} />
              );
            })}
          </ul>
          {remaining > 0 ? (
            <button
              type="button"
              onClick={() => setLimit((value) => value + PAGE)}
              className={cx(button("quiet"), "mt-2 w-full")}
            >
              Show {nextPage} more {nextPage === 1 ? "event" : "events"}
              <span className="font-normal text-stone-500">· {remaining} left</span>
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

function EventBlock({
  group,
  fresh,
  isNew,
  actions,
}: {
  group: EventGroup;
  fresh: Set<string>;
  isNew: boolean;
  actions: RowActions;
}) {
  const when = formatWhen(group.latest.timestamp);
  return (
    <li className={cx("py-4 first:pt-3 last:pb-1", isNew && "animate-rise-in")}>
      <div className="flex items-baseline justify-between gap-3">
        {/* Non-breaking space before each "·" so a wrapped line never starts with one. */}
        <h3 className="min-w-0 text-sm text-stone-500">
          <span className="font-semibold text-stone-900">{group.discipline.split(" · ").join("\u00a0· ")}</span>
          {group.category ? (
            <>
              {"\u00a0· "}
              <span className="whitespace-nowrap">{group.category}</span>
            </>
          ) : null}
        </h3>
        {when ? (
          <time dateTime={group.latest.timestamp} className="shrink-0 text-xs text-stone-500 tabular-nums">
            {when}
          </time>
        ) : null}
      </div>
      <ol className="mt-3 flex flex-col gap-3">
        {group.rows.map((row) => (
          // Preview ids are second-resolution timestamps, so two saves in one
          // second can share an id. The row number keeps React keys unique.
          <ResultRow key={`${row.id}:${row.sheetRow}`} row={row} fresh={!isNew && fresh.has(row.id)} actions={actions} />
        ))}
      </ol>
    </li>
  );
}

function ResultRow({ row, fresh, actions }: { row: ShownRow; fresh: boolean; actions: RowActions }) {
  // A save from this phone that didn't go through. Rows on their way look like any other.
  const unsent = row.pending && row.pending.status !== "sending" ? row.pending : null;
  return (
    <li className={cx("flex flex-col gap-2", fresh && "animate-rise-in")}>
      <div className="flex items-center gap-3">
        <MedalBadge place={row.position} />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-stone-900 wrap-anywhere">{row.athleteName}</p>
          <p className="text-sm text-stone-500">
            {row.district ? <span className="font-medium text-stone-700">{row.district}</span> : "No district"}
            {row.bib ? <> · Bib {row.bib}</> : null}
          </p>
        </div>
        <p className={cx("shrink-0 text-right", unsent && "text-stone-400 line-through")}>
          <span className={cx("block text-lg/6 font-semibold tabular-nums", unsent ? "text-stone-400" : "text-stone-900")}>
            +{row.points}
          </span>
          <span className="block text-xs text-stone-500">{row.points === 1 ? "pt" : "pts"}</span>
        </p>
      </div>
      {unsent ? (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200 sm:ml-13">
          <p className="flex items-start gap-2 font-medium">
            <WarningCircleIcon weight="fill" className="mt-0.5 size-4 shrink-0 text-red-600" />
            <span className="min-w-0">
              {unsent.status === "taken" && unsent.taken
                ? `Not saved: ${placeLabel(row.position)} is taken by ${unsent.taken.athleteName}`
                : "Not saved"}
              {unsent.status === "failed" && unsent.error ? (
                <span className="font-normal text-red-800"> · {unsent.error}</span>
              ) : null}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {unsent.status === "taken" ? (
              <button
                type="button"
                onClick={() => actions.onSaveAnyway(unsent.key)}
                aria-label={`Save anyway: ${row.athleteName}`}
                className={cx(button("secondary", "sm"), "bg-white")}
              >
                Save anyway
              </button>
            ) : (
              <button
                type="button"
                onClick={() => actions.onRetry(unsent.key)}
                aria-label={`Retry saving ${row.athleteName}`}
                className={cx(button("secondary", "sm"), "bg-white")}
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => actions.onRemove(unsent.key)}
              aria-label={`Remove ${row.athleteName}`}
              className={cx(button("secondary", "sm"), "bg-white")}
            >
              Remove
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/**
 * Groups rows by event. Input is newest first, so groups come out in order of
 * their latest save, and each group's first row is its newest.
 */
function groupByEvent(rows: ShownRow[]): EventGroup[] {
  const groups = new Map<string, EventGroup>();
  for (const row of rows) {
    let group = groups.get(row.event);
    if (!group) {
      const [discipline, category] = splitEvent(row.event);
      group = { event: row.event, discipline, category, latest: row, rows: [] };
      groups.set(row.event, group);
    }
    group.rows.push(row);
  }
  // Stable sort: a repeated place keeps its newest entry first.
  for (const group of groups.values()) group.rows.sort((a, b) => a.position - b.position);
  return [...groups.values()];
}

/** "Great Jharkhand Run · 5 km · Women 18–30" → ["Great Jharkhand Run · 5 km", "Women 18–30"]. */
function splitEvent(event: string): [string, string] {
  const cut = event.lastIndexOf(" · ");
  return cut === -1 ? [event, ""] : [event.slice(0, cut), event.slice(cut + 3)];
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const LINK_STYLE: Record<LinkState, { label: string; pill: string; dot: string }> = {
  live: { label: "Live", pill: "bg-emerald-50 text-emerald-800 ring-emerald-200", dot: "bg-emerald-500" },
  local: { label: "Preview", pill: "bg-amber-50 text-amber-900 ring-amber-200", dot: "bg-amber-500" },
  down: { label: "Reconnecting", pill: "bg-red-50 text-red-800 ring-red-200", dot: "bg-red-500" },
};

function LiveStatus({ link, updatedAt }: { link: LinkState; updatedAt: string }) {
  const style = LINK_STYLE[link];
  const clock = updatedAt ? formatWhen(updatedAt) : "";
  return (
    <p className={cx("inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1", style.pill)}>
      <span aria-hidden="true" className={cx("size-2 rounded-full", style.dot)} />
      <span>{style.label}</span>
      {clock ? (
        <>
          <span aria-hidden="true">·</span>
          <span className="sr-only">updated</span>
          <time dateTime={updatedAt} className="tabular-nums">
            {clock}
          </time>
        </>
      ) : null}
    </p>
  );
}
