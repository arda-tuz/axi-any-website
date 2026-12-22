import { rmSync } from "node:fs";
import { join } from "node:path";
import type { Site } from "./site.ts";
import { cachePath, readJson, writeJsonAtomic } from "./state.ts";

/**
 * Answers of the operations that declare `cache`, kept between runs under `cache/responses/` of
 * the state folder (0600, next to the session they were read with). One file per request: the
 * operation, its address and its body make the key. Signing in, signing out and every write the
 * tool sends empty the folder, so an answer never outlives the state it was read from.
 */
export interface StoredAnswer {
  /** When the site sent it, or last said it is unchanged (HTTP 304). */
  savedAt: string;
  status: number;
  /** Lower-case names, without `set-cookie`. */
  headers: Record<string, string>;
  text: string;
}

const dir = (site: Site): string => cachePath(site, "responses");

export async function answerKey(parts: unknown[]): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

export function readAnswer(site: Site, key: string): StoredAnswer | undefined {
  const stored = readJson<StoredAnswer>(join(dir(site), `${key}.json`));
  return stored && typeof stored.text === "string" && typeof stored.savedAt === "string" && Number.isFinite(Date.parse(stored.savedAt)) && typeof stored.headers === "object" && stored.headers !== null ? stored : undefined;
}

/** The cache is an optimisation: failing to write it never fails the command. */
export function writeAnswer(site: Site, key: string, answer: StoredAnswer): void {
  try {
    writeJsonAtomic(join(dir(site), `${key}.json`), answer, 0o600);
  } catch {
    // Nothing to do: the next run asks the site.
  }
}

export function clearAnswers(site: Site): void {
  rmSync(dir(site), { recursive: true, force: true });
}
