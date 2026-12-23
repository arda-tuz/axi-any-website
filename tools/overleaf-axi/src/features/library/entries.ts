import { dict, dicts, fail, str, usage, type Dict } from "axi-site-kit";
import { near } from "../../room.ts";
import { api } from "./api.ts";

/** Every entry of the library, or of its trash. */
export async function loadLibrary(search?: string, trashed = false): Promise<Dict[]> {
  const rows: Dict[] = [];
  let cursor = "";
  do {
    const page = dict(await api.call("lib-list", { query: { limit: 100, ...(search ? { search } : {}), ...(trashed ? { trashed: true } : {}), ...(cursor ? { cursor } : {}) } }));
    rows.push(...dicts(page.items));
    cursor = str(page.nextCursor);
  } while (cursor);
  return rows;
}
/** Entries by key or id. */
export const pickEntries = (all: Dict[], given: string[]): Dict[] =>
  [...new Set(given)].map((key) => {
    const found = all.filter((one) => one.key === key || one.id === key);
    if (found.length > 1) usage(`${found.length} entries have the key '${key}'`, ["Name one by its id:", ...found.map((one) => `${str(one.id)}: ${str(dicts(one.fields)[0]?.editableValue)}`)]);
    return found[0] ?? fail("NOT_FOUND", `the library has no entry '${key}'`, near(key, all.map((one) => str(one.key)), "The keys"));
  });
