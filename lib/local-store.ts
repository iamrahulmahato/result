import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import type { Result } from "@/lib/types";

const file = path.join(process.cwd(), ".data", "results.json");

export async function readLocal(): Promise<Result[]> {
  try {
    const raw = await readFile(file, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isResult);
  } catch {
    return [];
  }
}

export async function clearLocal() {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, "[]\n");
}

export async function appendLocal(row: Result) {
  const all = await readLocal();
  all.push(row);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(all, null, 2));
  return row;
}

function isResult(value: unknown): value is Result {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<Result>;
  return (
    typeof row.id === "string" &&
    typeof row.event === "string" &&
    typeof row.athleteName === "string" &&
    typeof row.district === "string" &&
    (row.position === 1 || row.position === 2 || row.position === 3)
  );
}
