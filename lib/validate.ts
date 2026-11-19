import { cleanText, FORMULA_RULE, looksLikeFormula } from "@/lib/text";
import type { EntryInput, Position } from "@/lib/types";

export function validateEntry(body: unknown): { ok: true; value: EntryInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "The entry could not be read." };
  }

  const raw = body as Record<string, unknown>;
  const event = cleanText(raw.event, 140);
  const athleteName = cleanText(raw.athleteName, 80);
  const district = cleanText(raw.district, 40);
  const bib = cleanText(raw.bib, 10);
  const enteredBy = cleanText(raw.enteredBy, 60);
  const pin = cleanText(raw.pin, 20);
  const position = Number(raw.position);
  const allowTaken = raw.allowTaken === true;
  const saveKey = typeof raw.saveKey === "string" && /^[A-Za-z0-9-]{8,64}$/.test(raw.saveKey) ? raw.saveKey : "";

  // Events and districts come from the LIST tab, or from the bib lookup, so
  // they are checked for shape here instead of against a fixed list.
  if (!event) {
    return { ok: false, error: "Choose an event." };
  }
  if (position !== 1 && position !== 2 && position !== 3) {
    return { ok: false, error: "Position must be 1st, 2nd, or 3rd." };
  }
  if (athleteName.length < 2) {
    return { ok: false, error: "Enter the athlete's name." };
  }
  if (!district) {
    return { ok: false, error: "Choose a district." };
  }
  if (bib && !/^[A-Za-z0-9-]+$/.test(bib)) {
    return { ok: false, error: "Bib number can use letters, numbers, and hyphens." };
  }
  const formula = (
    [
      ["Event", event],
      ["Athlete name", athleteName],
      ["District", district],
      ["Entered by", enteredBy],
    ] as const
  ).find(([, value]) => looksLikeFormula(value));
  if (formula) {
    return { ok: false, error: `${formula[0]} ${FORMULA_RULE}.` };
  }

  return {
    ok: true,
    value: {
      event,
      position: position as Position,
      athleteName,
      district,
      bib,
      enteredBy,
      pin,
      allowTaken,
      saveKey,
    },
  };
}

