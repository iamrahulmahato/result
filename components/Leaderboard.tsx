"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { TrophyIcon } from "@phosphor-icons/react";
import { pointsLabel, type PointTable } from "@/lib/points";
import { placeLabel } from "@/lib/standings";
import type { Position, Standing } from "@/lib/types";
import { useReveal } from "@/lib/use-reveal";
import { CardHeader, EmptyState, MEDAL, MedalDot, SkeletonRows, card, cx } from "@/components/ui";

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const PLACES: Position[] = [1, 2, 3];

/**
 * Column widths, shared by the header and the rows so they line up. Phones get
 * a tight grid so district names keep about 150px or more at 360px wide; wider
 * screens get more air.
 */
const COL = {
  row: "gap-2 sm:gap-3",
  rank: "w-7 sm:w-8",
  counts: "sm:gap-1",
  count: "w-5 sm:w-6",
  points: "w-9 sm:w-10",
};

type Props = {
  rows: Standing[];
  /** Points for each place, shown in the key under the title. */
  points: PointTable;
  ready: boolean;
};

export function Leaderboard({ rows, points: perPlace, ready }: Props) {
  const reveal = useReveal<HTMLElement>();
  const uid = useId();
  const [armed, setArmed] = useState(false);
  const rowNodes = useRef(new Map<string, HTMLLIElement>());
  const pointNodes = useRef(new Map<string, HTMLSpanElement>());
  const flashNodes = useRef(new Map<string, HTMLSpanElement>());
  const lastTops = useRef(new Map<string, number>());
  const lastPoints = useRef(new Map<string, number>());

  // The first data the page loads with appears as is. Only later changes move.
  useEffect(() => {
    if (ready) setArmed(true);
  }, [ready]);

  // Rank changes slide rows to their new place (FLIP), new districts rise in,
  // changed totals roll up and the district that scored gets a brief tint.
  // Web Animations keep this to transform and opacity, and do not replay when
  // React reorders the rows.
  useLayoutEffect(() => {
    const tops = new Map<string, number>();
    rowNodes.current.forEach((node, district) => tops.set(district, node.offsetTop));
    const points = new Map(rows.map((row) => [row.district, row.points]));
    const previousTops = lastTops.current;
    const previousPoints = lastPoints.current;
    lastTops.current = tops;
    lastPoints.current = points;

    if (!armed || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    tops.forEach((top, district) => {
      const node = rowNodes.current.get(district);
      if (!node) return;
      const before = previousTops.get(district);
      if (before === undefined) {
        node.animate(
          [
            { opacity: 0, transform: "translateY(24px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 450, easing: EASE },
        );
      } else if (before !== top) {
        node.animate([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], {
          duration: 450,
          easing: EASE,
        });
      }
    });

    points.forEach((value, district) => {
      const before = previousPoints.get(district);
      if (before === undefined || before === value) return;
      pointNodes.current.get(district)?.animate(
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 400, easing: EASE },
      );
      flashNodes.current.get(district)?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], {
        duration: 500,
        easing: "ease-out",
      });
    });
  }, [rows, armed]);

  return (
    <section
      id="points"
      ref={reveal}
      aria-labelledby={`${uid}-title`}
      className={cx(card, "scroll-below-nav")}
    >
      <CardHeader
        id={`${uid}-title`}
        icon={TrophyIcon}
        title="District points"
        description={
          // Doubles as the key for the medal dots that head the columns below.
          <span className="flex flex-wrap gap-x-3">
            {PLACES.map((place) => (
              <span key={place} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <MedalDot place={place} />
                {placeLabel(place)} {pointsLabel(perPlace[place])}
              </span>
            ))}
          </span>
        }
      />

      {!ready ? (
        <SkeletonRows rows={4} round />
      ) : rows.length === 0 ? (
        <EmptyState icon={TrophyIcon} title="No points yet">
          Districts appear here as soon as the first result is saved.
        </EmptyState>
      ) : (
        <>
          <div
            aria-hidden="true"
            className={cx(
              "mt-4 flex items-center border-b border-stone-200 pb-2 text-xs font-medium text-stone-500",
              COL.row,
            )}
          >
            <span className={cx("text-center", COL.rank)}>#</span>
            <span className="min-w-0 flex-1">District</span>
            <span className={cx("flex", COL.counts)}>
              {PLACES.map((place) => (
                <span key={place} className={cx("grid place-items-center", COL.count)}>
                  <span className={cx("size-2.5 rounded-full", MEDAL[place].dot)} />
                </span>
              ))}
            </span>
            <span className={cx("text-right", COL.points)}>Pts</span>
          </div>

          <ol className="relative flex flex-col divide-y divide-stone-100">
            {rows.map((row, index) => {
              const rank = index + 1;
              return (
                <li
                  key={row.district}
                  ref={(node) => {
                    if (node) rowNodes.current.set(row.district, node);
                    else rowNodes.current.delete(row.district);
                  }}
                  className={cx("relative isolate flex items-center py-3", COL.row)}
                >
                  <span
                    aria-hidden="true"
                    ref={(node) => {
                      if (node) flashNodes.current.set(row.district, node);
                      else flashNodes.current.delete(row.district);
                    }}
                    className="pointer-events-none absolute -inset-x-2 inset-y-1 -z-10 rounded-lg bg-accent-soft opacity-0"
                  />
                  <span className="sr-only">
                    {`Rank ${rank}, ${row.district}: ${row.points} ${row.points === 1 ? "point" : "points"}. ${row.first} first, ${row.second} second, ${row.third} third.`}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cx(
                      "grid aspect-square shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums",
                      COL.rank,
                      rank <= 3 ? MEDAL[rank as Position].badge : "text-stone-500",
                    )}
                  >
                    {rank}
                  </span>
                  {/* Wraps only at spaces and hyphens; the columns leave room for the longest single word. */}
                  <span aria-hidden="true" className="min-w-0 flex-1 text-base font-semibold text-stone-900 wrap-break-word">
                    {row.district}
                  </span>
                  <span aria-hidden="true" className={cx("flex text-sm tabular-nums", COL.counts)}>
                    {[row.first, row.second, row.third].map((count, slot) => (
                      <span
                        key={slot}
                        className={cx("text-center", COL.count, count ? "text-stone-700" : "text-stone-300")}
                      >
                        {count}
                      </span>
                    ))}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cx("text-right text-lg font-semibold text-stone-900 tabular-nums", COL.points)}
                  >
                    <span
                      ref={(node) => {
                        if (node) pointNodes.current.set(row.district, node);
                        else pointNodes.current.delete(row.district);
                      }}
                      className="inline-block"
                    >
                      {row.points}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>

          {rows.length > 1 ? (
            <p className="mt-4 text-sm text-stone-500">
              Level on points? More 1st places ranks higher, then more 2nd places.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
