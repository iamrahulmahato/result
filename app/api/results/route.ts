import crypto from "crypto";
import { participantSource } from "@/lib/participants";
import { appendResult, connectionMode, errorMessage, errorStatus, readSheet, TakenError } from "@/lib/sheets";
import { validateEntry } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

function pinOk(given: string | undefined) {
  const expected = process.env.ENTRY_PIN ?? "";
  if (!expected) return true;
  const left = Buffer.from(given ?? "");
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/**
 * GET /api/results → the results and the points per place.
 * GET /api/results?lists=1 → the same, with the form's dropdowns from the LIST
 * tab. Phones ask for them on page load and every few minutes.
 */
export async function GET(request: Request) {
  const mode = connectionMode();
  const withLists = new URL(request.url).searchParams.get("lists") === "1";
  try {
    const { results, points, lists, listsStatus, scriptVersion } = await readSheet({ lists: withLists });
    return Response.json(
      {
        ok: true,
        mode,
        pinRequired: Boolean(process.env.ENTRY_PIN),
        // Whether the form shows the bib Find button.
        bibLookup: participantSource().status !== "off",
        updatedAt: new Date().toISOString(),
        scriptVersion,
        points,
        // The form's dropdowns from the LIST tab; null when it couldn't be read.
        ...(withLists ? { lists, listsStatus } : {}),
        results,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    return Response.json({ ok: false, mode, error: errorMessage(error) }, { status: errorStatus(error), headers: NO_STORE });
  }
}

/**
 * POST /api/results → saves one result.
 * 201 { ok, result }: saved. 200 { ok, result, duplicate: true }: this athlete
 * was already saved in this place, nothing new was written. 409 { ok: false,
 * taken }: someone else has this place in this event; send allowTaken: true to
 * save anyway.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "The entry could not be read." }, { status: 400, headers: NO_STORE });
  }

  const parsed = validateEntry(body);
  if (!parsed.ok) {
    return Response.json({ ok: false, error: parsed.error }, { status: 400, headers: NO_STORE });
  }
  if (!pinOk(parsed.value.pin)) {
    return Response.json({ ok: false, error: "That entry code is not right." }, { status: 401, headers: NO_STORE });
  }

  try {
    const { result, duplicate } = await appendResult(parsed.value);
    return Response.json(
      duplicate ? { ok: true, result, duplicate: true } : { ok: true, result },
      { status: duplicate ? 200 : 201, headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof TakenError) {
      return Response.json({ ok: false, error: error.message, taken: error.taken }, { status: 409, headers: NO_STORE });
    }
    return Response.json({ ok: false, error: errorMessage(error) }, { status: errorStatus(error), headers: NO_STORE });
  }
}
