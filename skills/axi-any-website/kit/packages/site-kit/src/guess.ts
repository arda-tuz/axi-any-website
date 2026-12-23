import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Site } from "./site.ts";
import { cachePath, readJson, readSession, writeJsonAtomic } from "./state.ts";

/**
 * Two requests of which the second needs the first only for an id: which folder "Recipes" is, then what is in it. The id
 * hardly ever changes, so the one of the last run is taken for a guess and both go out together. The site's answer still
 * decides: when it names another id, the guess is thrown away and the second request is made again. Nothing is ever
 * printed from what was kept, so there is no age to state and nothing to refresh.
 *
 * For reads only: a write waits for the right id.
 */
export async function guessing<Key, Answer>(
  site: Site,
  /** What is looked up, with every word that makes it another one: `folder recipes`. */
  what: string,
  find: () => Promise<Key>,
  use: (key: Key) => Promise<Answer>,
): Promise<{ key: Key; answer: Answer }> {
  const user = readSession(site)?.user;
  const file = join(cachePath(site, "guesses"), `${createHash("sha256").update(JSON.stringify([user?.id ?? user?.name ?? "", what])).digest("hex").slice(0, 16)}.json`);
  const kept = (readJson(file) as { key: Key } | undefined)?.key;
  const guess = kept === undefined ? undefined : use(kept);
  guess?.catch(() => undefined);
  const key = await find();
  if (guess && JSON.stringify(key) === JSON.stringify(kept)) {
    try {
      return { key, answer: await guess };
    } catch {
      // Right id, failed request: it is asked for once more below, as it would have been without a guess.
    }
  } else {
    try {
      writeJsonAtomic(file, { key }, 0o600);
    } catch {
      // Nowhere to keep it: the next run is slower, this one is right.
    }
  }
  return { key, answer: await use(key) };
}
