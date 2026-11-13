import { POINTS } from "@/lib/catalog";
import type { Position } from "@/lib/types";

/** Points for 1st, 2nd and 3rd. */
export type PointTable = Record<Position, number>;

export const PLACES: Position[] = [1, 2, 3];

/**
 * The table from the sheet's Config tab, as sent by Apps Script. A place
 * without a number keeps its default (5, 3 or 1), the same rule the Points
 * formulas in the sheet use.
 */
export function parsePointTable(value: unknown): PointTable {
  const table: PointTable = { ...POINTS };
  if (!value || typeof value !== "object") return table;
  const raw = value as Record<string, unknown>;
  for (const place of PLACES) {
    const points = raw[place];
    if (typeof points === "number" && Number.isFinite(points)) table[place] = points;
  }
  return table;
}

export function sameTable(a: PointTable, b: PointTable) {
  return PLACES.every((place) => a[place] === b[place]);
}

/** "1 pt", "4 pts". */
export function pointsLabel(points: number) {
  return `${points} ${points === 1 ? "pt" : "pts"}`;
}
