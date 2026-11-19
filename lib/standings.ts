import type { Result, Standing } from "@/lib/types";

export function standings(results: Result[]): Standing[] {
  const map = new Map<string, Standing>();

  for (const result of results) {
    const district = result.district.trim();
    if (!district) continue;
    const row = map.get(district) ?? {
      district,
      points: 0,
      first: 0,
      second: 0,
      third: 0,
    };
    row.points += result.points;
    if (result.position === 1) row.first += 1;
    else if (result.position === 2) row.second += 1;
    else if (result.position === 3) row.third += 1;
    map.set(district, row);
  }

  return [...map.values()].sort(
    (a, b) =>
      b.points - a.points ||
      b.first - a.first ||
      b.second - a.second ||
      a.district.localeCompare(b.district),
  );
}

function squash(text: string) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Text compared the way the sheet's place check compares it: case and extra spaces don't count. */
export function sameText(a: string, b: string) {
  return squash(a) === squash(b);
}

type Entry = Pick<Result, "event" | "position" | "athleteName" | "district">;

/** The same athlete and district in the same place of the same event: one result, however often it was sent. */
export function sameResult(a: Entry, b: Entry) {
  return (
    a.position === b.position &&
    sameText(a.event, b.event) &&
    sameText(a.athleteName, b.athleteName) &&
    sameText(a.district, b.district)
  );
}

export function newestFirst<T extends Result>(results: T[]): T[] {
  return [...results].sort((a, b) => {
    const ta = Date.parse(a.timestamp);
    const tb = Date.parse(b.timestamp);
    const aOk = !Number.isNaN(ta);
    const bOk = !Number.isNaN(tb);
    if (aOk && bOk && ta !== tb) return tb - ta;
    return b.sheetRow - a.sheetRow;
  });
}

export function placeLabel(position: number) {
  if (position === 1) return "1st";
  if (position === 2) return "2nd";
  if (position === 3) return "3rd";
  return String(position);
}

export function formatWhen(input: string) {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return input;

  const zone = "Asia/Kolkata";
  const time = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: zone,
  }).format(date);

  const key = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  if (key.format(date) === key.format(new Date())) return time;

  const day = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: zone,
  }).format(date);
  return `${day}, ${time}`;
}

export function formatClock(input: string) {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(date);
}
