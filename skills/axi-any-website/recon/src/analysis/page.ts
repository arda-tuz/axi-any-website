import type { PageSpot, Shape } from "../core/core.ts";
import { core } from "../core/instance.ts";
import { checkFixture, violation, type Fixture, type KitShape, type PageLocator } from "../fixture-format.ts";
import type { BodyFile, IndexRecord } from "../ledger/model.ts";
import { buildFixture, findMaps, kitShapeOf, Synthesizer, type FixtureInput, type MapOverrides } from "./fixture.ts";

/** A record whose answer is a document: the page's own HTML (shim `pagedata()` or `pageload()`), or a document of a HAR. */
export const isDocument = (rec: IndexRecord): boolean => rec.kind === "document" || (rec.res.kind === "html" && rec.method === "GET" && (rec.res.size ?? 0) > 0 && rec.kind !== "fetch" && rec.kind !== "xhr");

export function spotsOf(body: BodyFile | null): PageSpot[] {
  const html = body?.response?.text;
  return typeof html === "string" ? core.pageData(html) : [];
}

/** `variable SHELF` or just `SHELF`, `script __DATA__`, `attribute data-page`, `script #2`. */
export function findSpot(spots: PageSpot[], name: string): PageSpot | undefined {
  return spots.find((x) => x.name === name) ?? spots.find((x) => x.name.split(" ")[1] === name || x.name.startsWith(`${name} `));
}

/** The value at a dot path (`props.pageProps`), or undefined. */
export function atPath(value: unknown, path: string | undefined): unknown {
  let v = value;
  for (const key of path ? path.split(".") : []) {
    if (v === null || typeof v !== "object") return undefined;
    v = (v as Record<string, unknown>)[key];
  }
  return v;
}

const inScript = (json: string): string => json.replace(/</g, "\\u003c");
const inAttribute = (text: string): string => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

export interface PageFixtureInput extends FixtureInput {
  /** Spots to write, by name, each with an optional dot path; none: every spot that holds JSON. */
  picks: { name: string; at?: string }[];
}

/**
 * A page fixture (kit/docs/fixture-format.md, "Page fixtures"): the document with its real structure around
 * the data spots (the same script tags, ids, variable names and assignment forms) and invented values inside
 * them, plus one `response.page.data` entry per spot with the contract shape of the real value.
 */
export function buildPageFixture(input: PageFixtureInput): { fixture: Fixture; spots: { name: string; at?: string; chars: number; maps: string[] }[]; skipped: string[] } {
  const all = spotsOf(input.body);
  const usable = all.filter((x) => x.json && x.from);
  const skipped = all.filter((x) => !x.json || !x.from).map((x) => `${x.name} (${x.json ? "a JSON script without an id: no locator names it" : "a JavaScript literal, not JSON"})`);
  const picks = input.picks.length
    ? input.picks.map((p) => {
        const spot = findSpot(all, p.name);
        if (!spot) throw new Error(`no data spot named "${p.name}" in request ${input.rec.n}; spots: ${all.map((x) => x.name).join(", ") || "none"}`);
        if (!spot.json || !spot.from) throw new Error(`"${spot.name}" cannot be a page-fixture spot: ${spot.json ? "no locator names it (a script without an id)" : "its text is a JavaScript literal, not JSON"}`);
        if (atPath(spot.value, p.at) === undefined) throw new Error(`"${spot.name}" has nothing at ${p.at}`);
        return { spot, at: p.at };
      })
    : usable.map((spot) => ({ spot, at: undefined as string | undefined }));
  if (picks.length === 0) throw new Error(`request ${input.rec.n} holds no data spot a page fixture can name${skipped.length ? `; found only: ${skipped.join(", ")}` : ""}`);

  const fixture = buildFixture(input);
  const synth = new Synthesizer();
  const data: NonNullable<Fixture["response"]["page"]>["data"] = [];
  const parts: string[] = [];
  const rows: { name: string; at?: string; chars: number; maps: string[] }[] = [];
  // In document order, so that "the first assignment" stays the first.
  for (const { spot, at } of [...picks].sort((a, b) => a.spot.start - b.spot.start)) {
    const real = atPath(spot.value, at);
    const maps = findMaps([real], input.overrides);
    const shape = kitShapeOf(real, maps);
    let invented = synth.value(real, maps);
    // Only the way down to the path is kept of what surrounds it.
    for (const key of at ? at.split(".").reverse() : []) invented = { [key]: invented };
    const json = JSON.stringify(invented);
    const from = spot.from as PageLocator;
    if ("variable" in from) {
      parts.push(spot.form.endsWith("JSON.parse(") ? `<script>${spot.form}${inScript(JSON.stringify(inScript(json)))});</script>` : `<script>${spot.form}${inScript(json)};</script>`);
    } else if ("script" in from) {
      parts.push(`<script id="${inAttribute(from.script)}"${spot.form ? ` type="${inAttribute(spot.form)}"` : ""}>${inScript(json)}</script>`);
    } else {
      const el = spot.form.toLowerCase();
      parts.push(`<${el}${from.element ? ` id="${inAttribute(from.element)}"` : ""} ${from.attribute}="${inAttribute(json)}">${VOID.has(el) ? "" : `</${el}>`}`);
    }
    data.push({ from, ...(at ? { at } : {}), shape });
    rows.push({ name: spot.name, ...(at ? { at } : {}), chars: spot.chars, maps: [...maps] });
  }
  // The scripts the document loads say where the site's code is: kept as they are, they hold no data.
  const html = input.body?.response?.text ?? "";
  const sources = [...html.matchAll(/<script\b[^>]*\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi)].map((m) => m[1] ?? m[2] ?? "").filter((src) => src && !/^data:/i.test(src));
  const kept = [...new Set(sources)].slice(0, 30).map((src) => `<script src="${inAttribute(src.split("?")[0] as string)}"></script>`);
  const body = `<!doctype html><html><head><meta charset="utf-8"><title>synthesized</title></head><body>${parts.join("")}${kept.join("")}</body></html>`;

  fixture.response.body_kind = "text";
  fixture.response.body = body;
  fixture.response.shape = null;
  fixture.response.page = { data };
  const slug = fixture.request.path
    .replace(/\{[^}]*\}/g, "id")
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  fixture.id = `page-${(slug || "root").slice(0, 60)}-${core.checksum(JSON.stringify([fixture.request.origin, fixture.request.path, Object.keys(fixture.request.query).sort(), data.map((d) => [d.from, d.at ?? ""])])).slice(0, 6)}`;
  const notes = (fixture.x_recon.notes ?? []).filter((n) => !/^the captured body was cut/.test(n));
  const mapped = rows.filter((r) => r.maps.length).map((r) => `${r.name}: ${r.maps.slice(0, 8).join(", ")}`);
  if (mapped.length) notes.push(`maps (keys are data: invented in the body, {"*": S} in the shape): ${mapped.join("; ")}`);
  if (skipped.length) notes.push(`not written as spots: ${skipped.slice(0, 12).join(", ")}`);
  if (input.body?.response?.truncated) notes.push("the stored document was cut at the capture cap: spots past the cut are not in this fixture");
  if (notes.length) fixture.x_recon.notes = notes;
  else delete fixture.x_recon.notes;

  const problem = checkFixture(fixture) ?? checkPage(fixture);
  if (problem) throw new Error(`the page fixture for request ${input.rec.n} is not valid: ${problem}`);
  return { fixture, spots: rows, skipped };
}

/** What a reader does before it loads a page fixture: every spot is read from the body by its locator and conforms to its shape. */
export function checkPage(fixture: Fixture): string | null {
  const page = fixture.response.page;
  if (!page) return "response.page is missing";
  const found = core.pageData(String(fixture.response.body ?? ""));
  for (const d of page.data) {
    const spot = found.find((x) => x.json && JSON.stringify(x.from) === JSON.stringify(d.from));
    if (!spot) return `the spot ${JSON.stringify(d.from)} cannot be read from response.body`;
    const value = atPath(spot.value, d.at);
    if (value === undefined) return `the spot ${JSON.stringify(d.from)} has nothing at ${d.at}`;
    const bad = violation(value, d.shape as KitShape);
    if (bad) return `the spot ${JSON.stringify(d.from)} does not conform to its shape (${bad})`;
  }
  return null;
}

export type { Shape };
