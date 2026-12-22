import { chmodSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { atPath, findSpot, isDocument, spotsOf } from "../analysis/page.ts";
import { flagInt, flagString } from "../args.ts";
import type { Command } from "../command.ts";
import { core } from "../core/instance.ts";
import { fail } from "../errors.ts";
import { findRecord, readBody } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { carry, cut, open, SITE_ARG } from "./common.ts";

const command: Command = {
  spec: {
    path: "page",
    summary: "Data inside a page's own HTML: the stored documents, and each one's data spots by name, size and shape",
    positionals: [SITE_ARG, { name: "seq", desc: "Sequence number of a document (none: list the documents)" }],
    flags: [
      { name: "show", type: "string", value: "<name>[@path]", desc: "Print the value of one spot, or of a dot path inside it (`__NEXT_DATA__@props.pageProps`)" },
      { name: "max", type: "int", value: "<n>", desc: "With --show: characters to print", default: 3000 },
      { name: "out", type: "string", value: "<file>", desc: "With --show: write the whole value to this file (mode 0600) instead of printing it" },
    ],
    examples: [`${BIN} page shop`, `${BIN} page shop 41`, `${BIN} page shop 41 --show SHELF`, `${BIN} page shop 41 --show __NEXT_DATA__@props.pageProps`],
    notes: [
      "A document reaches the ledger through `await __recon.pagedata()` or `await __recon.pageload()` in the page, or as a document entry of a HAR",
      "A data spot is what the kit's page fixtures can name: a script variable assigned a JSON value, a script tag with an id whose text is JSON, an attribute whose value is JSON. A JavaScript literal that is not JSON is listed (size and keys) but is not a spot",
      "Names and shapes only unless --show: the ledger holds the document raw",
    ],
  },
  run: async (parsed) => {
    const { site } = open(parsed);
    const c = carry(parsed);
    const docs = site.records.filter(isDocument);
    const raw = parsed.positionals[1];
    if (raw === undefined) {
      if (docs.length === 0) {
        return {
          documents: `0 documents in site "${site.name}"`,
          help: ["In the page: `await __recon.pagedata()` lists the data inside the document and stores the document; then drain and ingest", `A HAR recorded over a page load holds the document too: \`${BIN} ingest ${site.name} <file.har>${c}\``],
        };
      }
      const rows = docs.map((rec) => {
        const spots = spotsOf(readBody(site, rec.n));
        const usable = spots.filter((x) => x.json && x.from);
        return { seq: rec.n, url: `${rec.host}${rec.path}`, chars: rec.res.size ?? 0, spots: usable.length, other: spots.length - usable.length, names: usable.slice(0, 6).map((x) => x.name.split(" ").slice(1).join(" ")).join(", ") + (usable.length > 6 ? `, +${usable.length - 6}` : "") || "-" };
      });
      return {
        count: `${docs.length} document${docs.length === 1 ? "" : "s"}`,
        documents: rows,
        help: [`Run \`${BIN} page ${site.name} <seq>${c}\` for a document's spots`, "`spots`: data a page fixture can name. `other`: JavaScript literals that are not JSON, and JSON scripts without an id"],
      };
    }
    const rec = findRecord(site, raw);
    const body = readBody(site, rec.n);
    if (typeof body?.response?.text !== "string") fail("BAD_INPUT", `request ${rec.n} holds no document text`, [`Run \`${BIN} page ${site.name}${c}\` for the documents of this site`]);
    const spots = spotsOf(body);
    const show = flagString(parsed, "show");
    if (show !== undefined) {
      const [name, at] = show.split("@") as [string, string | undefined];
      const spot = findSpot(spots, name);
      if (!spot) fail("NOT_FOUND", `no data spot named "${name}" in request ${rec.n}`, [`spots: ${spots.map((x) => x.name).join(", ") || "none"}`]);
      const value = spot.json ? atPath(spot.value, at) : undefined;
      if (spot.json && value === undefined) fail("NOT_FOUND", `"${spot.name}" has nothing at ${at}`, [`its shape: ${core.sig(core.shape(spot.value), 3, 12)}`]);
      const text = spot.json ? JSON.stringify(value, null, 1) : (body.response.text as string).slice(spot.start, spot.start + spot.chars);
      const out = flagString(parsed, "out");
      if (out) {
        const file = resolve(out);
        try {
          writeFileSync(file, text, { mode: 0o600 });
          chmodSync(file, 0o600);
        } catch (error) {
          fail("IO_ERROR", `cannot write ${file}: ${(error as Error).message}`);
        }
        return { spot: spot.name, ...(at ? { at } : {}), written: `${text.length} characters to ${file}` };
      }
      const shown = cut(text, flagInt(parsed, "max") ?? 3000);
      return { spot: spot.name, ...(at ? { at } : {}), kind: spot.json ? "json" : "a JavaScript literal, not JSON", value: shown.text, ...(shown.cut ? { help: [`Cut at --max: \`--out <file>\` writes all ${shown.total} characters`] } : {}) };
    }
    const rows = spots.map((x) => ({ name: x.name, kind: x.json ? (x.from ? "json" : "json, no locator") : "not JSON", chars: x.chars, shape: x.json ? core.sig(core.shape(x.value), 3, 14) : `keys ${(x.keys ?? []).slice(0, 14).join(",") || "?"}` }));
    const usable = spots.filter((x) => x.json && x.from);
    return {
      document: { seq: rec.n, url: rec.url, chars: rec.res.size ?? 0, ...(rec.res.truncated ? { cut: "the stored text was cut at the capture cap" } : {}), ...(rec.note ? { note: rec.note } : {}) },
      count: `${spots.length} data spot${spots.length === 1 ? "" : "s"}${spots.length !== usable.length ? ` (${usable.length} a page fixture can name)` : ""}`,
      spots: rows.length ? rows : "0 data spots: no script variable, script tag with an id or attribute of this document holds a JSON object or array. The page's data comes by request",
      help: [
        ...(usable.length ? [`Run \`${BIN} fixture ${site.name} --page ${rec.n} --out <dir>${c}\` to write the page fixture (real structure, invented values)`] : []),
        ...(spots.length ? [`Run \`${BIN} page ${site.name} ${rec.n} --show <name>${c}\` for one value`] : []),
        ...(spots.some((x) => !x.json) ? ["`not JSON`: a JavaScript literal (unquoted keys, expressions). No page fixture can name it: the CLI has to fetch the page and extract it in its own code"] : []),
      ],
    };
  },
};

export default command;
