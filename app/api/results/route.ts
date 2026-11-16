import crypto from "crypto";
import { participantSource } from "@/lib/participants";
import { appendResult, connectionMode, errorMessage, errorStatus, readSheet } from "@/lib/sheets";
import { validateEntry } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function pinOk(given: string | undefined) {
  const expected = process.env.ENTRY_PIN ?? "";
  if (!expected) return true;
  const left = Buffer.from(given ?? "");
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export async function GET() {
  const mode = connectionMode();
  try {
    const { results, points, lists, listsStatus } = await readSheet();
    return Response.json(
      {
        ok: true,
        mode,
        pinRequired: Boolean(process.env.ENTRY_PIN),
        // Whether the form shows the bib Find button.
        bibLookup: participantSource().status !== "off",
        updatedAt: new Date().toISOString(),
        points,
        // The form's dropdowns from the LIST tab; null when it couldn't be read.
        lists,
        listsStatus,
        results,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { ok: false, mode, error: errorMessage(error) },
      { status: errorStatus(error), headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "The entry could not be read." }, { status: 400 });
  }

  const parsed = validateEntry(body);
  if (!parsed.ok) {
    return Response.json({ ok: false, error: parsed.error }, { status: 400 });
  }
  if (!pinOk(parsed.value.pin)) {
    return Response.json({ ok: false, error: "That entry code is not right." }, { status: 401 });
  }

  try {
    const result = await appendResult(parsed.value);
    return Response.json({ ok: true, result }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { ok: false, error: errorMessage(error) },
      { status: errorStatus(error), headers: { "Cache-Control": "no-store" } },
    );
  }
}
