import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { flagBool, flagList, flagString } from "../args.ts";
import { buildFixture } from "../analysis/fixture.ts";
import { buildPageFixture } from "../analysis/page.ts";
import { linkRequests } from "../analysis/link.ts";
import type { Command } from "../command.ts";
import { fail, usage } from "../errors.ts";
import { findRecord, readBody } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { open, SITE_ARG } from "./common.ts";

const command: Command = {
  spec: {
    path: "fixture",
    summary: "Write captured requests as test fixtures: request template, synthesized response, response contract shape",
    positionals: [SITE_ARG, { name: "seq", desc: "Sequence numbers to export", variadic: true }],
    flags: [
      { name: "out", type: "string", value: "<dir>", desc: "Folder to write <id>.json files into (required; created if missing)" },
      { name: "force", type: "boolean", desc: "Replace an existing file of the same id whose content differs (a hand edit, or an earlier capture of the same form)" },
      { name: "map", type: "list", value: "<path,..>", desc: "Objects whose keys are data (ids, names) that the rules did not see: `$.tags.count` in the response, `req$.filters` in the request body" },
      { name: "struct", type: "list", value: "<path,..>", desc: "Objects the rules took for a map but whose keys are field names" },
      { name: "union", type: "boolean", desc: "One fixture for every captured form of the request: query names and body keys that some calls lack are optional (`name?`)" },
      { name: "page", type: "list", value: "<seq,..>", desc: "Documents to write as page fixtures: the data inside the HTML (`recon page <site>` lists the documents)" },
      { name: "spot", type: "list", value: "<name[@path],..>", desc: "With --page: only these data spots, each with an optional dot path inside its value (default: every JSON spot)" },
    ],
    examples: [`${BIN} fixture shop 12 19 --out fixtures`, `${BIN} fixture shop 12 --out fixtures --map '$.stock_by_store'`, `${BIN} fixture shop --page 41 --out fixtures`, `${BIN} fixture shop --page 41 --spot __NEXT_DATA__@props.pageProps --out fixtures`],
    notes: [
      "Format: fixture_version 1 of the kit's fixture format (kit/docs/fixture-format.md): its fake server, verify-params and baseline load these files",
      "No value of the capture is written: the request holds names and shapes only, the response body is invented value by value (same structure, same formats), booleans and nulls are kept. The capture itself stays in the ledger, raw",
      "response.shape is the contract: types only, merged over every captured answer of the same endpoint",
      'A map (an object whose keys are data: ids, names, keys that differ between the captured answers) gets invented keys and the map shape {"*": S}; each fixture lists its maps under x_recon.notes. Correct a miss with --map <path>, a false hit with --struct <path>',
      "A path segment that is not a plain word (an address, a name with a dot, a mixed id) is written as {text}; a plain-word segment such as a user name cannot be told from an API word: check the paths",
      "request.effect is read, write or unknown, from the HTTP method, the operation name and the {write} given to mark(); unknown is never treated as a read",
      "--page writes a page fixture (the kit's \"Page fixtures\"): response.body is a document that keeps the real structure around each data spot (script tags, ids, variable names, assignment forms) with invented values inside, and response.page.data names each spot with the shape of its real value. The file is written only if every spot can be read back from that document by its locator",
      "Type tags (`__typename`, `type`, `kind`, `entryType`) and the words of an entry id (`cursor-bottom-1000001`) are kept: the code under test decides by them. Two equal numbers in one object become different ones",
      "An answer with status 200 that is the site's refusal (`error` filled, no data) is written as `<id>-refused-..` with response.refused: the kit's fake serves it only when a test selects it",
      "Ids are stable and unique: a readable name plus a hash of the request's form (path template, discriminator, query names, body shape, status). Another form of the same endpoint gets its own file; an existing file with other content is kept unless --force",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const outFlag = flagString(parsed, "out");
    if (!outFlag) usage("--out is required for `fixture`", [`${BIN} fixture ${site.name} <seq>... --out <dir>`]);
    const dir = resolve(outFlag);
    const overrides = { map: flagList(parsed, "map"), struct: flagList(parsed, "struct") };
    const records = [...new Set(parsed.positionals.slice(1))].map((raw) => findRecord(site, raw));
    const pages = [...new Set(flagList(parsed, "page"))].map((raw) => findRecord(site, raw));
    if (records.length + pages.length === 0) usage("`fixture` needs sequence numbers, or --page <seq>", [`${BIN} fixture ${site.name} <seq>... --out <dir>`, `${BIN} fixture ${site.name} --page <seq> --out <dir>`]);
    const picks = flagList(parsed, "spot").map((raw) => {
      const [name, at] = raw.split("@") as [string, string | undefined];
      return at ? { name, at } : { name };
    });
    if (picks.length && pages.length !== 1) usage("--spot names the data spots of one document: give exactly one --page <seq>");
    const load = (n: number) => readBody(site, n);
    const links = linkRequests(
      site.records.filter((r) => !analysis.byN.get(r.n)?.noise),
      load,
    );
    const used = new Map<string, number>();
    const force = flagBool(parsed, "force");
    const rows: Record<string, unknown>[] = [];
    let kept = 0;
    const files: { file: string; text: string }[] = [];
    for (const rec of [...records, ...pages]) {
      const endpoint = analysis.byN.get(rec.n);
      if (!endpoint) fail("NOT_FOUND", `request ${rec.n} has no endpoint`);
      if (!/^https?:/.test(rec.url)) fail("BAD_INPUT", `request ${rec.n} is a ${rec.kind} to ${rec.host}: only HTTP requests can be written as fixtures`, ["Sockets and streams have no single response to replay"]);
      const input = { rec, body: load(rec.n), endpoint, siblings: endpoint.records.map((r) => ({ rec: r, body: load(r.n) })), links, site: site.name, overrides, union: flagBool(parsed, "union") };
      let fixture;
      let spots = "";
      if (pages.includes(rec)) {
        try {
          const made = buildPageFixture({ ...input, picks });
          fixture = made.fixture;
          spots = made.spots.map((x) => `${x.name}${x.at ? `@${x.at}` : ""}`).join(", ");
        } catch (error) {
          fail("BAD_INPUT", (error as Error).message, [`Run \`${BIN} page ${site.name} ${rec.n}\` for the data spots of this document`]);
        }
      } else fixture = buildFixture(input);
      const id = fixture.id;
      if (used.has(id)) {
        rows.push({ seq: rec.n, id, file: `same form as request ${used.get(id)}: not written twice`, maps: "", effect: fixture.request.effect, request: "", response: "" });
        continue;
      }
      used.set(id, rec.n);
      const file = join(dir, `${id}.json`);
      const text = `${JSON.stringify(fixture, null, 2)}\n`;
      let state = "written";
      if (existsSync(file)) {
        const old = readFileSync(file, "utf8");
        if (old === text) state = "unchanged";
        else if (force) state = "replaced (--force)";
        else state = "kept: a file of this id exists with other content (--force replaces it)";
      }
      if (state === "written" || state.startsWith("replaced")) files.push({ file, text });
      if (state.startsWith("kept")) kept++;
      rows.push({ seq: rec.n, id, file: state, maps: (fixture.x_recon.notes ?? []).filter((n) => /^(request )?maps /.test(n)).map((n) => n.slice(n.indexOf("): ") + 3)).join("; ") || "-", effect: fixture.request.effect, request: `${fixture.request.method} ${fixture.request.path}${fixture.request.discriminator ? ` ${fixture.request.discriminator.key}=${fixture.request.discriminator.value.slice(0, 40)}` : ""}`, response: spots ? `${fixture.response.status} document with ${fixture.response.page?.data.length} data spot${fixture.response.page?.data.length === 1 ? "" : "s"}: ${spots}` : `${fixture.response.status} ${fixture.response.body_kind}` });
    }
    try {
      mkdirSync(dir, { recursive: true });
      for (const f of files) {
        writeFileSync(f.file, f.text, { mode: 0o600 });
        chmodSync(f.file, 0o600);
      }
    } catch (error) {
      fail("IO_ERROR", `cannot write fixtures into ${dir}: ${(error as Error).message}`);
    }
    const unknown = rows.filter((r) => r.effect === "unknown").length;
    return {
      written: `${files.length} fixture${files.length === 1 ? "" : "s"} in ${dir}${kept ? `; ${kept} existing file${kept === 1 ? "" : "s"} kept` : ""}`,
      fixtures: rows,
      help: [
        "Ids are a readable name plus a hash of the request's form: another form of the same endpoint (other query names, another status) is another file, never an overwrite",
        ...(kept ? ["A kept file differs from what this capture gives (a hand edit, or another capture of the same form): pass --force to replace it"] : []),
        ...(unknown ? [`${unknown} fixture${unknown === 1 ? " has" : "s have"} effect unknown: a non-GET nothing vouches for. Capture it under mark(label, {write: true|false}) and export again, or treat it as a write`] : []),
        "Leaf values and the keys of the listed maps are invented; path segments that are not plain words are {text}. A plain-word segment (a user name), enum-like strings, and a map whose keys are plain words seen in one capture only cannot be told from API words: read the paths and keys before committing (--map <path> fixes a missed map)",
      ],
    };
  },
};

export default command;
