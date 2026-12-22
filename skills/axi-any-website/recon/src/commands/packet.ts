import { describeValue } from "../analysis/creds.ts";
import { diffRequests } from "../analysis/diff.ts";
import type { Endpoint } from "../analysis/endpoints.ts";
import { findMaps, kitShapeOf } from "../analysis/fixture.ts";
import { linkRequests, type Link } from "../analysis/link.ts";
import { isDocument, spotsOf } from "../analysis/page.ts";
import { operationName, recordRw } from "../analysis/rw.ts";
import { refusal } from "../analysis/refusal.ts";
import { slotsOf } from "../analysis/slots.ts";
import { sourceText, tagsOf, unread } from "../analysis/tags.ts";
import { flagBool, flagInt, flagList } from "../args.ts";
import type { Command } from "../command.ts";
import type { Shape } from "../core/core.ts";
import { core } from "../core/instance.ts";
import { fail } from "../errors.ts";
import type { BodyFile, IndexRecord } from "../ledger/model.ts";
import { readBody } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { carry, open, SITE_ARG, statusOf } from "./common.ts";

const seqs = (list: IndexRecord[]): string => {
  const n = list.map((r) => r.n);
  return n.length > 6 ? `${n.slice(0, 5).join(",")},..,${n[n.length - 1]} (${n.length})` : n.join(",");
};

/** What one call was sent, in a line: the variables of a GraphQL operation, else the query and the body. */
function inputOf(rec: IndexRecord, body: BodyFile | null): string {
  const query = URL.canParse(rec.url) ? [...new URL(rec.url).searchParams] : [];
  const sent = body?.request.body;
  const variables = (sent?.value as { variables?: unknown } | undefined)?.variables ?? query.find(([k]) => k === "variables")?.[1];
  const text =
    variables !== undefined
      ? typeof variables === "string" ? variables : JSON.stringify(variables)
      : [query.map(([k, v]) => `${k}=${v}`).join("&"), sent?.text ?? sent?.fields?.map(([k, v]) => `${k}=${v}`).join("&") ?? ""].filter(Boolean).join(" ");
  return text.length > 160 ? `${text.slice(0, 160)}... (${text.length} characters)` : text || "-";
}

const command: Command = {
  spec: {
    path: "packet",
    summary: "Everything a builder needs for inventory rows, in one document: requests, parameters and their sources, response shapes, writes, page data, what the page showed",
    positionals: [SITE_ARG, { name: "row", desc: "Inventory row ids: the `feature` given to mark() and the id given to snap()", required: true, variadic: true }],
    flags: [
      { name: "full", type: "boolean", desc: "Print every constant and the whole snapshot text (default: 16 constants, 2500 characters of the snapshot)" },
      { name: "depth", type: "int", value: "<n>", desc: "Levels of a response shape to print", default: 6 },
      { name: "skip", type: "list", value: "<text,..>", desc: "Leave out requests whose host and path hold one of these texts (`video.example,.m3u8,/timeline`)" },
      { name: "src", type: "list", value: "<path,..>", desc: "Source files or folders of the CLI: entry kinds of the answers that no file there names are listed as unread" },
    ],
    examples: [`${BIN} packet shop item-list`, `${BIN} packet shop item-list cart-add --full`, `${BIN} packet shop feed --skip video.example,.m3u8 --src src/features/feed`],
    notes: [
      "A packet is built from the ledger alone: the builder who reads it needs neither the page nor the capture",
      "Per request of the row: its identity, whether it writes, what the page sets (headers, credentials and where the page gets each), its parameters with the earlier response each value came from, its constants, the response shape merged over every captured sample, and how the samples differ",
      "`calls` lists the row's requests one by one with what each was sent. An answer with status 200 that is the site's refusal is named apart (`refused`): it is in no response shape, and the fixture command names a capture that worked first",
      "`kinds` lists what the entries of a tagged list can be (`__typename`, `type`, entry ids), with counts: each is a case the command prints or leaves out on purpose",
      "Values shown are those of the capture (the ledger is raw): a packet is working data, like the ledger. The fixture commands it lists write the files that are safe to commit",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const full = flagBool(parsed, "full");
    const depth = flagInt(parsed, "depth") ?? 6;
    const load = (n: number) => readBody(site, n);
    const skip = flagList(parsed, "skip");
    const skipped = (r: IndexRecord): boolean => skip.some((text) => `${r.host}${r.path}`.includes(text));
    const src = flagList(parsed, "src");
    let code: string | null = null;
    if (src.length) {
      try {
        code = sourceText(src);
      } catch (error) {
        fail("IO_ERROR", `cannot read the source for --src: ${(error as Error).message}`);
      }
    }
    const real = site.records.filter((r) => !analysis.byN.get(r.n)?.noise);
    let links: Link[] | null = null;
    const linked = (): Link[] => (links ??= linkRequests(real, load));
    const known = [...new Set([...site.records.map((r) => r.feature), ...site.snaps.map((x) => x.id)].filter((x): x is string => typeof x === "string"))];

    const ids = parsed.positionals.slice(1);
    const held = (id: string): boolean => known.includes(id) || Object.values(site.meta.captures).some((cap) => (cap.marks ?? []).some((m) => m.feature === id));
    const packets = ids.map((id) => {
      // One row of several without a capture is a fact about that row, not a reason to print none.
      if (!held(id) && ids.some(held)) return { row: id, captured: "nothing: no mark(), no request and no snapshot names this row" };
      const captured = site.records.filter((r) => r.feature === id);
      const mine = captured.filter((r) => !skipped(r));
      const snaps = site.snaps.filter((x) => x.id === id);
      const marks = Object.values(site.meta.captures).flatMap((cap) => (cap.marks ?? []).filter((m) => m.feature === id));
      if (captured.length + snaps.length + marks.length === 0) {
        fail("NOT_FOUND", `nothing was captured for row "${id}" in site "${site.name}"`, [
          known.length ? `rows with captures: ${known.slice(0, 30).join(", ")}${known.length > 30 ? `, +${known.length - 30}` : ""}` : 'no capture names a row: pass {feature: "<row id>"} to __recon.mark()',
          `Run \`${BIN} list ${site.name}${c}\` for every request`,
        ]);
      }
      const out: Record<string, unknown> = { row: id };
      const actions = [...new Map(marks.map((m) => [m.action, m])).values()];
      out.actions = actions.length ? actions.map((m) => `${m.action}${m.write === undefined ? "" : ` (write=${m.write})`}: ${m.requests} request${m.requests === 1 ? "" : "s"}`) : [...new Set(mine.map((r) => r.action).filter((a): a is string => a !== null))];
      if (captured.length > mine.length) out.skipped = `${captured.length - mine.length} request${captured.length - mine.length === 1 ? "" : "s"} by --skip`;
      const silent = actions.filter((m) => m.requests === 0);

      // ---- the requests that serve the row ----
      const endpoints = [...new Set(mine.filter((r) => !isDocument(r) && r.kind !== "link").map((r) => analysis.byN.get(r.n)))].filter((e): e is Endpoint => e !== undefined);
      const serving = endpoints.filter((e) => !e.noise);
      const requests = serving.map((ep) => {
        const here = ep.records.filter((r) => r.feature === id);
        // An answer that is the site's refusal says nothing about what the operation answers: a capture that worked stands for it.
        const refusals = new Map(ep.records.flatMap((r) => ((why) => (why === undefined ? [] : [[r.n, why] as const]))(refusal(r.status, load(r.n)?.response))));
        const worked = (r: IndexRecord): boolean => !refusals.has(r.n) && (r.status === undefined || r.status < 400);
        const first = (here.find(worked) ?? ep.records.find(worked) ?? here[0]) as IndexRecord;
        const body = load(first.n);
        const effect = recordRw(first);
        const entry: Record<string, unknown> = {
          endpoint: `${ep.id} ${ep.identity}`,
          samples: `seq ${seqs(here)}${ep.records.length > here.length ? `; ${ep.records.length - here.length} more under other rows` : ""} | status ${[...new Set(ep.records.map(statusOf))].join(",")}`,
          effect:
            effect.rw === "write"
              ? `WRITES (${effect.basis === "name" ? `its name, "${operationName(first)}", reads like a mutation` : effect.basis === "declared" ? "declared with mark()" : effect.basis === "operation" ? "a GraphQL mutation" : `a ${first.method}`})`
              : effect.rw === "read"
                ? `read (${effect.basis === "declared" ? "declared with mark()" : effect.basis === "operation" ? "a GraphQL query" : `a ${first.method}`})`
                : `unknown: a ${first.method} ${core.nameReads(operationName(first)) === "fetch" ? `named like a fetch ("${operationName(first)}")` : `whose name ("${operationName(first)}") says nothing`}. A read only if the page shows that nothing changed: capture it under mark(label, {write: false}) then`,
        };
        if (first.kind === "ws" || first.kind === "sse") entry.transport = `${first.kind}: ${first.frames ? `${first.frames.out} frames out, ${first.frames.in} in` : "no frames"} (\`${BIN} show ${site.name} ${first.n} --body${c}\`)`;
        if (first.cred) entry.cookies = first.cred === "omit" ? "not sent" : `sent by the browser (${first.cred})`;
        const creds = first.creds ?? [];
        const credAt = new Set(creds.map((x) => x.at));
        const pageHeaders = Object.keys(first.headers).filter((h) => !credAt.has(`header:${h}`));
        if (pageHeaders.length) entry.headers = pageHeaders.map((h) => `${h}: ${first.headers[h]}`.slice(0, 120));
        if (creds.length) {
          entry.credentials = creds.map((x) => {
            const issued = linked().find((l) => l.n === first.n && l.slot === x.at && l.kind === "credential");
            const from = issued ? analysis.byN.get(issued.from) : undefined;
            return `${x.at} (${describeValue(x.v)}): ${x.src ? `the page reads it from ${x.src.expr}` : issued ? `issued by ${from ? from.identity : `request ${issued.from}`} at ${issued.at}` : "source not seen in this capture"}`;
          });
        }
        // Two samples tell parameters from constants; a third is the held-out check.
        const others = ep.records.filter((r) => r.n !== first.n);
        const second = others.find((r) => r.url !== first.url || r.req.sig !== first.req.sig || r.req.size !== first.req.size) ?? others[0];
        const source = (slot: string, a: IndexRecord, b?: IndexRecord): string => {
          const la = linked().find((x) => x.n === a.n && x.slot === slot && x.kind !== "credential");
          const lb = b ? linked().find((x) => x.n === b.n && x.slot === slot && x.kind !== "credential") : la;
          if (!la || !lb || la.at !== lb.at) return "";
          const from = analysis.byN.get(la.from);
          return `${from ? from.identity : `request ${la.from}`} at ${la.at}${la.kind === "parameter" ? " (an item of a list)" : ""}`;
        };
        if (second) {
          const third = others.find((r) => r.n !== second.n);
          const d = diffRequests({ rec: first, body }, { rec: second, body: load(second.n) }, third ? { rec: third, body: load(third.n) } : undefined);
          const params = d.parameters.filter((p) => p.slot !== "host");
          entry.parameters = params.length ? params.map((p) => ({ slot: p.slot, type: p.type, examples: `${p.a} | ${p.b}`, from: source(p.slot, first, second) || "the caller (no earlier response holds it)" })) : `none: seq ${first.n} and ${second.n} are the same in every slot. Capture the action with another input to see its parameters`;
          if (d.optional.length) entry.optional = d.optional.map((o) => `${o.slot} (${o.in})`);
          const constants = d.constants.filter((k) => k.slot !== "method" && k.slot !== "host");
          const shown = full ? constants : constants.slice(0, 16);
          if (shown.length) entry.constants = shown.map((k) => `${k.slot} = ${k.value}${source(k.slot, first) ? ` (also in ${source(k.slot, first)})` : ""}`);
          if (constants.length > shown.length) entry.more_constants = `${constants.length - shown.length}: \`${BIN} diff ${site.name} ${first.n} ${second.n}${c}\``;
          entry.compared = `seq ${first.n} and ${second.n}${d.holdout ? `; held-out seq ${third?.n}: ${d.holdout.result === "pass" ? "pass" : `FAIL (${d.holdout.violations.map((v) => v.slot).slice(0, 5).join(", ")})`}` : ""}`;
        } else {
          const slots = linked().filter((l) => l.n === first.n && l.kind !== "credential");
          entry.parameters = `1 sample (seq ${first.n}): parameters cannot be told from constants. Capture the action again with another input`;
          if (slots.length) entry.values_from_earlier_responses = slots.map((l) => `${l.slot} = ${l.value.slice(0, 60)}: ${source(l.slot, first)}`);
          const req = body?.request.body;
          const q = (() => {
            try {
              return [...new URL(first.url).searchParams.keys()];
            } catch {
              return [];
            }
          })();
          if (q.length) entry.query = q.join(", ");
          if (req && req.kind !== "none") entry.body = first.req.sig ?? req.kind;
        }
        // The answer: one shape over every sample of the same status class, maps written as maps.
        const ok = (r: IndexRecord): boolean => Math.floor((r.status ?? 0) / 100) === Math.floor((first.status ?? 0) / 100) && refusals.has(r.n) === refusals.has(first.n);
        const answers = ep.records.filter(ok).map((r) => ({ r, res: load(r.n)?.response }));
        const values = answers.filter((x) => x.res?.kind === "json" && x.res.value !== undefined).map((x) => x.res?.value);
        if (values.length) {
          const maps = findMaps(values);
          const shape = values.map((v) => kitShapeOf(v, maps) as Shape).reduce((a, b) => core.mergeShape(a, b));
          entry.response = `${first.status ?? "-"} json | ${core.sig(shape, depth, 40)}`;
          const tags = tagsOf(values);
          if (tags.length) entry.kinds = tags.slice(0, 12).map((t) => `${t.path}: ${[...t.kinds].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([kind, seen]) => `${kind} (${seen})`).join(", ")}`);
          if (code !== null) {
            const missing = unread(tags, code);
            if (missing.length) entry.kinds_unread = missing.map((m) => `${m.kind} (${m.seen}) at ${m.path}: no file under ${src.join(", ")} names it`);
          }
          if (maps.size) entry.maps = `keys are data at ${[...maps].slice(0, 10).join(", ")}`;
          const optional = JSON.stringify(shape).match(/"[^"]+\?":/g);
          const sizes = answers.map((x) => x.r.res.size ?? 0);
          const hashes = new Set(answers.map((x) => x.r.res.hash));
          entry.samples_differ =
            values.length < 2
              ? "1 answer captured: optional keys and empty lists are not known yet"
              : `${values.length} answers, ${hashes.size === 1 ? "all identical" : `${hashes.size} different (${Math.min(...sizes)}-${Math.max(...sizes)} chars)`}${optional ? `; keys not in every answer: ${[...new Set(optional.map((k) => k.slice(1, -3)))].slice(0, 20).join(", ")}` : hashes.size > 1 ? "; the same keys in every answer" : ""}`;
        } else {
          const res = first.res;
          entry.response = `${first.status ?? "-"} ${res.kind}${res.ctype ? ` (${res.ctype})` : ""}${res.size !== undefined ? `, ${res.size} chars` : res.bytes ? `, ${res.bytes} bytes` : ""}${res.sig ? ` | ${res.sig}` : ""}`;
        }
        const errors = ep.records.filter((r) => !ok(r) && !refusals.has(r.n) && r.status !== undefined);
        if (refusals.size) entry.refused = [...refusals].slice(0, 6).map(([n, why]) => `seq ${n}: status ${site.records.find((r) => r.n === n)?.status}, the site's answer is an error: ${why}`);
        const forms = new Set(ep.records.filter(ok).map((r) => `${[...(URL.canParse(r.url) ? new URL(r.url).searchParams.keys() : [])].sort().join(",")} ${r.req.sig ?? ""}`));
        const failed = [...errors.slice(0, 1).map((r) => r.n), ...[...refusals.keys()].filter((n) => n !== first.n).slice(0, 1)];
        if (errors.length) entry.other_statuses = [...new Set(errors.map((r) => `${r.status} (seq ${r.n})`))].join(", ");
        entry.fixture = /^https?:/.test(first.url) ? `${BIN} fixture ${site.name} ${[first.n, ...failed].join(" ")}${forms.size > 1 ? " --union" : ""} --out fixtures${c}` : "none: a socket has no single response to replay";
        return entry;
      });
      out.requests = requests.length ? requests : `0 requests were captured under row "${id}"${mine.some(isDocument) ? ": its data is in the document (see page_data)" : ""}`;
      const calls = mine.filter((r) => !isDocument(r) && r.kind !== "link" && !analysis.byN.get(r.n)?.noise);
      if (calls.length > 1) {
        out.calls = calls.slice(0, full ? undefined : 40).map((r) => {
          const why = refusal(r.status, load(r.n)?.response);
          return { seq: r.n, operation: operationName(r) || r.path, status: `${statusOf(r)}${why === undefined ? "" : " refused"}`, sent: inputOf(r, load(r.n)) };
        });
        if (!full && calls.length > 40) out.more_calls = `${calls.length - 40}: --full lists all`;
      }
      const noisy = endpoints.filter((e) => e.noise);
      if (noisy.length) out.left_out = `${noisy.length} endpoint${noisy.length === 1 ? "" : "s"} of this row classified as noise (${[...new Set(noisy.map((e) => (e.noise as { class: string }).class))].join(", ")}): \`${BIN} noise ${site.name}${c}\``;

      // ---- does the row write? ----
      const writes = serving.filter((e) => e.records.some((r) => r.feature === id && recordRw(r).rw === "write"));
      const unknown = serving.filter((e) => e.records.some((r) => r.feature === id && recordRw(r).rw === "unknown"));
      out.writes = writes.length || unknown.length ? `${writes.length ? `yes: ${writes.map((e) => e.identity).join("; ")}` : "none by method, name or declaration"}${unknown.length ? ` | not known: ${unknown.map((e) => e.identity).join("; ")}` : ""}` : serving.length ? "no: every request of this row is a read" : "no request to judge";

      // ---- links and downloads ----
      const linksOut = mine.filter((r) => r.kind === "link");
      if (linksOut.length) {
        out.downloads = linksOut.map((r) => {
          const res = load(r.n)?.response;
          const h = res?.headers ?? {};
          return `seq ${r.n} ${r.host}${core.pathTemplate(r.path)} | ${r.status !== undefined ? `HEAD ${r.status}${res?.redirected ? `, redirected to ${new URL(res.redirected).host}` : ""}${res?.ctype ? `, ${res.ctype}` : ""}${h["content-disposition"] ? `, ${h["content-disposition"].replace(/filename\*?=("[^"]*"|[^;]*)/gi, "filename=<name>")}` : ""}${res?.bytes ? `, ${res.bytes} bytes` : ""}` : "headers not readable from the page (another origin)"} | ${(r.note ?? "").split(":")[0]}`;
        });
      }

      // ---- data inside the document ----
      // The documents of the pages this row's requests were sent from and its snapshots were taken on.
      const pages = new Set([...mine.map((r) => r.page ?? ""), ...snaps.map((x) => x.url)].map((u) => u.split("#")[0]).filter(Boolean));
      const docs = site.records.filter((r) => isDocument(r) && (r.feature === id || pages.has(r.url.split("#")[0] as string)));
      const lastDocs = [...new Map(docs.map((r) => [`${r.host}${core.pathTemplate(r.path)}`, r])).values()];
      // A spot is involved in the row when the page showed its strings (the snapshot) or the row's requests sent its values.
      const shownText = snaps.map((x) => x.text).join("\n");
      const sent = new Map<string, string>();
      for (const r of mine) {
        for (const x of r.creds ?? []) sent.set(x.v, x.at);
        for (const [slot, v] of slotsOf(r, load(r.n))) if (typeof v === "string" && v.length >= 4 && !sent.has(v)) sent.set(v, slot);
      }
      let all = 0;
      const pageData = lastDocs.flatMap((r) => {
        const spots = spotsOf(load(r.n));
        all += spots.length;
        return spots.flatMap((x) => {
          // Per path, the different values the page showed.
          const shown = new Map<string, Set<string>>();
          const sentAt: string[] = [];
          // The keys of a map are data: its values share one path, `{}`.
          const maps = x.json ? findMaps([x.value]) : new Set<string>();
          const walk = (v: unknown, path: string, depth: number): void => {
            if (depth > 30 || shown.size + sentAt.length > 40) return;
            if (typeof v === "string") {
              if (v.length >= 4 && shownText.includes(v)) shown.set(path, (shown.get(path) ?? new Set()).add(v));
              const slot = sent.get(v);
              if (slot && !sentAt.some((s) => s.startsWith(`${path} `))) sentAt.push(`${path} = ${slot}`);
            } else if (Array.isArray(v)) for (const item of v.slice(0, 500)) walk(item, `${path}[]`, depth + 1);
            else if (v && typeof v === "object") for (const [k, item] of Object.entries(v)) walk(item, maps.has(path) ? `${path}{}` : `${path}.${k}`, depth + 1);
          };
          if (x.json) walk(x.value, "$", 0);
          // With neither a snapshot nor a request to go by, every spot may be the row's data.
          const blind = shownText === "" && requests.length === 0;
          if (!blind && shown.size === 0 && sentAt.length === 0) return [];
          const why = [shown.size ? `the page shows ${[...shown].sort((a, b) => b[1].size - a[1].size).slice(0, 4).map(([p, n]) => `${p} (${n.size})`).join(", ")}` : "", sentAt.length ? `sent by this row: ${sentAt.slice(0, 4).join(", ")}` : ""].filter(Boolean).join("; ");
          return [{ document: `seq ${r.n} ${r.host}${core.pathTemplate(r.path)}`, spot: x.name, kind: x.json ? (x.from ? "json" : "json, no locator") : "not JSON", chars: x.chars, involved: why || "not known: no snapshot and no request of this row to compare with", shape: x.json ? core.sig(core.shape(x.value), Math.min(depth, 3), 14) : `keys ${(x.keys ?? []).slice(0, 12).join(",")}` }];
        });
      });
      if (pageData.length) {
        out.page_data = pageData;
        out.page_fixture = lastDocs.map((r) => `${BIN} fixture ${site.name} --page ${r.n} --out fixtures${c}`);
      } else {
        out.page_data = lastDocs.length
          ? all
            ? `none involved: the document (seq ${lastDocs.map((r) => r.n).join(", ")}) has ${all} data spot${all === 1 ? "" : "s"}, and none holds what this row showed or sent (\`${BIN} page ${site.name} ${(lastDocs[0] as IndexRecord).n}${c}\`)`
            : `0 data spots in the document (seq ${lastDocs.map((r) => r.n).join(", ")}): this row's data comes by request`
          : "no document stored for this row's page (`await __recon.pagedata()` in the page stores it)";
      }

      // ---- what the page showed ----
      if (snaps.length) {
        const latest = [...new Map(snaps.map((x) => [x.selector ?? "", x])).values()];
        out.shown = latest.map((x) => {
          const text = full || x.text.length <= 2500 ? x.text : `${x.text.slice(0, 2500)}\n... (${x.text.length} characters: --full prints all)`;
          return { region: x.selector ?? "whole page", page: (() => { try { const u = new URL(x.url); return `${u.host}${core.pathTemplate(u.pathname)}`; } catch { return x.url; } })(), counts: Object.entries(x.counts).map(([k, v]) => `${v} ${k}`).join(", ") || "none", ...(x.truncated ? { cut: `the page's text was cut at ${x.text.length}${x.chars ? ` of ${x.chars}` : ""} characters: snap() a smaller region, or pass {maxChars}` } : {}), text };
        });
      } else out.shown = `no snapshot: \`__recon.snap("${id}", "<selector>")\` in the page stores what the row looks like`;

      const open: string[] = [];
      if (snaps.some((x) => x.truncated)) open.push("a snapshot of this row is cut: what stands below the cut was never compared");
      if (silent.length) open.push(`${silent.length} marked action${silent.length === 1 ? "" : "s"} sent no request (${silent.map((m) => m.action).slice(0, 4).join("; ")}): the data was already in the page, in the document, or went around the recorder (\`__recon.missed()\`)`);
      if (requests.some((r) => typeof r.parameters === "string" && r.parameters.startsWith("1 sample"))) open.push("an endpoint with one sample: its parameters are a guess until a second capture");
      if (unknown.length) open.push("an effect is unknown: the CLI must not call that request from a command that only reads, until a capture settles it");
      if (open.length) out.open = open;
      return out;
    });
    return packets.length === 1 ? (packets[0] as Record<string, unknown>) : { packets };
  },
};

export default command;
