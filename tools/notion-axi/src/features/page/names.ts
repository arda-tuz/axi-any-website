import { cachePath, readJson, writeJsonAtomic, dict, str } from "axi-site-kit";
import { named, resolve } from "../../target.ts";
import { short, uuid } from "../../ids.ts";
import { same } from "../../names.ts";
import { site } from "../../site.ts";

/**
 * Titles this tool has shown, by id: a write names its page in words without a request for the title. Old names stay in
 * it, so a page found here by its title is read before it counts.
 */
const KEPT = 1000;
const file = (): string => cachePath(site, "titles.json");

export function remember(titles: Array<{ id: string; title: string }>): void {
  const known = titles.filter((one) => one.id && one.title);
  if (!known.length) return;
  const now = Object.fromEntries(known.map((one) => [short(one.id), one.title.slice(0, 120)]));
  const old = Object.entries(dict(readJson(file()))).filter(([id]) => !(id in now));
  try {
    writeJsonAtomic(file(), Object.fromEntries([...old, ...Object.entries(now)].slice(-KEPT)), 0o600);
  } catch {
    // Without it a write names its page by the address alone.
  }
}

export const titleKept = (id: string): string | undefined => str(dict(readJson(file()))[short(id)]) || undefined;

/** The pages that had this title when this tool last saw them. */
export const idsKept = (title: string): string[] => Object.entries(dict(readJson(file()))).filter(([, one]) => same(str(one), title)).slice(-20).map(([id]) => uuid(id));

/** `page 'Plan' https://...` */
export const say = (id: string, title?: string, what = "page"): string => named(what, id, title ?? titleKept(id));

/** The things named on the command line, all looked up together, each once. */
export async function several(given: string[], what: "page" | "database" | "page or database" = "page or database"): Promise<Array<{ id: string; title?: string }>> {
  const refs = await Promise.all(given.map((text) => resolve(text, what)));
  return refs.filter((one, i) => refs.findIndex((other) => other.id === one.id) === i).map((one) => ({ id: one.id, ...(one.title ? { title: one.title } : {}) }));
}
