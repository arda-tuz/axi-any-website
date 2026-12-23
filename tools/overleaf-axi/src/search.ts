import { cachePath, decodeEntities, dict, dicts, isAxiError, num, readJson, str, writeJsonAtomic, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { site } from "./site.ts";

/** The search box of the template gallery and of the help. Overleaf leaves both to Algolia; the key for searching stands in each of its pages. */

interface Key { appId: string; apiKey: string }
const file = (): string => cachePath(site, "search.json");
async function freshKey(): Promise<Key> {
  const html = String(await api.call("page-templates"));
  const found = dict(JSON.parse(decodeEntities(/name="ol-algolia"[^>]*content="([^"]*)"/.exec(html)?.[1] ?? "{}")));
  const key = { appId: str(found.appId), apiKey: str(found.apiKey) };
  writeJsonAtomic(file(), key, 0o600);
  return key;
}
/** One page of hits. The key is kept until Algolia no longer takes it. */
export async function search(index: "learn-wiki" | "gallery-production", query: string, count: number, from: number, fields: string[]): Promise<{ hits: Dict[]; total: number }> {
  const ask = async (key: Key): Promise<{ hits: Dict[]; total: number }> => {
    const answer = dict(await api.call("search", { path: { index }, query: { "x-algolia-application-id": key.appId, "x-algolia-api-key": key.apiKey }, body: { query, offset: from, length: count, attributesToRetrieve: fields, attributesToHighlight: [], attributesToSnippet: [] } }));
    return { hits: dicts(answer.hits), total: num(answer.nbHits) };
  };
  const kept = readJson<Key>(file());
  if (!kept) return ask(await freshKey());
  try {
    return await ask(kept);
  } catch (error) {
    if (!isAxiError(error) || !["FORBIDDEN", "AUTH_REQUIRED"].includes(error.code)) throw error;
    return ask(await freshKey());
  }
}
