import { readFile } from "fs/promises";
import path from "path";
import { connectAppsScript, errorMessage, errorStatus } from "@/lib/sheets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const text = await readFile(path.join(process.cwd(), "apps-script", "Code.gs"), "utf8");
  return new Response(text, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  let url = "";
  try {
    const body = (await request.json()) as { url?: string };
    url = body.url || "";
  } catch {
    return Response.json({ ok: false, error: "The link could not be read." }, { status: 400 });
  }

  try {
    const connected = await connectAppsScript(url);
    return Response.json(
      { ok: true, mode: "apps-script", results: connected.results, pushed: connected.pushed },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { ok: false, error: errorMessage(error) },
      { status: errorStatus(error), headers: { "Cache-Control": "no-store" } },
    );
  }
}
