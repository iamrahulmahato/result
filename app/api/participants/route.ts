import { findAthletes, LookupError, warmParticipants } from "@/lib/participants";
import { cleanText } from "@/lib/text";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/participants?bib=1042 → everyone the participant list has with that
 * bib: name, district, gender and events. Age and registration IDs are never sent.
 * GET /api/participants?warm=1 → reads the list ahead of the first lookup. Sends no athletes.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.get("warm") === "1") {
    return Response.json({ ok: true, ready: await warmParticipants() }, { headers: NO_STORE });
  }
  const bib = cleanText(params.get("bib") ?? "", 20);
  if (!bib || !/^[A-Za-z0-9-]+$/.test(bib)) {
    return Response.json(
      { ok: false, error: "Enter a bib number with letters, numbers and hyphens only." },
      { status: 400, headers: NO_STORE },
    );
  }
  try {
    const athletes = await findAthletes(bib);
    return Response.json({ ok: true, found: athletes.length > 0, athletes }, { headers: NO_STORE });
  } catch (error) {
    const known = error instanceof LookupError;
    return Response.json(
      { ok: false, error: known ? error.message : "Couldn't read the participant list." },
      { status: known ? error.status : 502, headers: NO_STORE },
    );
  }
}
