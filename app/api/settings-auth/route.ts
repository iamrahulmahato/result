import crypto from "crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Password for the Settings page. Set SETTINGS_PASSWORD (in .env.local, and in
 * the Vercel project settings for the live site) to change it. The check runs
 * here on the server, so the password is never sent to phones.
 */
const DEFAULT_PASSWORD = "12345gym";

function passwordOk(given: string) {
  const expected = process.env.SETTINGS_PASSWORD || DEFAULT_PASSWORD;
  // Comparing fixed-length digests keeps the time the same whatever was typed.
  const left = crypto.createHash("sha256").update(given).digest();
  const right = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(left, right);
}

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  let password = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    // Phone keyboards sometimes add a space after a suggestion.
    password = typeof body.password === "string" ? body.password.trim().slice(0, 200) : "";
  } catch {
    return Response.json({ ok: false, error: "The password could not be read." }, { status: 400, headers: NO_STORE });
  }

  if (!passwordOk(password)) {
    // A short pause on every wrong try makes guessing slow.
    await new Promise((resolve) => setTimeout(resolve, 600));
    return Response.json({ ok: false, error: "That password isn't right." }, { status: 401, headers: NO_STORE });
  }
  return Response.json({ ok: true }, { headers: NO_STORE });
}
