import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

const file = path.join(process.cwd(), ".data", "connection.json");

export function savedScriptUrl() {
  if (process.env.GOOGLE_APPS_SCRIPT_URL) return process.env.GOOGLE_APPS_SCRIPT_URL;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { appsScriptUrl?: string };
    return (parsed.appsScriptUrl || "").trim();
  } catch {
    return "";
  }
}

export function rememberScriptUrl(url: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ appsScriptUrl: url }, null, 2));
}
