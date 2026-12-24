#!/usr/bin/env node
// Make fixtures from what the live site answers to this tool: `node tools/fixture.mjs <group|site> [--as <operation>=<fixture id>] -- <command of notion-axi...>`
// It runs the built command against the live site and writes one fixture for each operation the command sent that has none of that id yet
// (`--force` writes it again). Nothing personal is kept: ids, addresses, names, times and every text that is not test content ("deneme") are
// invented anew, the same value always by the same one, so that ids still point at each other.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeShapes, shapeOf } from "axi-site-kit";

const root = join(import.meta.dirname, "..");
const split = process.argv.indexOf("--");
const own = process.argv.slice(2, split);
const command = process.argv.slice(split + 1);
const group = own[0];
if (!group || split < 0 || !command.length) throw new Error("node tools/fixture.mjs <group|site> [--as <operation>=<fixture id>] [--force] -- <command...>");
const names = Object.fromEntries(own.flatMap((word, i) => (word === "--as" ? [own[i + 1].split("=")] : [])));
const folder = group === "site" ? join(root, "fixtures") : join(root, "src", "features", group, "fixtures");
const logs = mkdtempSync(join(tmpdir(), "notion-fixture-"));
const env = { ...process.env, NOTION_AXI_SEND_LOG: join(logs, "send"), NOTION_AXI_ANSWER_LOG: join(logs, "answer"), NOTION_AXI_FRESH: "1" };
const ran = spawnSync(process.execPath, [join(root, "dist", "bin", "notion-axi.js"), ...command], { env, encoding: "utf8" });
if (ran.status !== 0) process.stdout.write(`the command ended with ${ran.status}:\n${ran.stdout}\n`);
const lines = (name) => (existsSync(join(logs, name)) ? readFileSync(join(logs, name), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const sent = lines("send").filter((line) => line.operation);
const answers = lines("answer");
rmSync(logs, { recursive: true, force: true });

const { site } = await import(join(root, "dist", "src", "site.js"));
const origins = { main: site.origin, ...Object.fromEntries(Object.entries(site.hosts).map(([alias, host]) => [alias, host.origin])) };

// ---- inventing ----
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const HEX32 = /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/gi;
// The same id gets the same invented one in every fixture, so that fixtures made at different times fit each other.
const fakeId = (real) => {
  const hex = createHash("sha256").update(`notion-axi fixture ${real.replace(/-/g, "").toLowerCase()}`).digest("hex");
  return `0e0e${hex.slice(0, 4)}-${hex.slice(4, 8)}-4${hex.slice(9, 12)}-8${hex.slice(13, 16)}-${hex.slice(16, 28)}`;
};
const texts = new Map();
const words = (text) => {
  if (!texts.has(text)) texts.set(text, `Örnek ${texts.size + 1}`);
  return texts.get(text);
};
const TIME = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-][\d:]+)?)?$/;
const KEEP = /deneme|notion-axi/i;
function text(value) {
  if (TIME.test(value)) return value;
  const inner = /^\s*[[{]/.test(value) ? tryJson(value) : undefined;
  if (inner !== undefined) return JSON.stringify(invent(inner));
  let out = value
    .replace(UUID, fakeId)
    .replace(HEX32, (hex) => fakeId(hex).replace(/-/g, ""))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "reader@example.com")
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, "192.0.2.7")
    .replace(/(X-Amz-[\w-]+|signature|expirationTimestamp|token|jwt)=[^&\s"')]+/gi, "$1=x")
    .replace(/[A-Za-z0-9+/_-]{40,}={0,2}/g, (long) => (UUID.test(long) || /^https?:/.test(long) || long.startsWith("//") ? long : "x".repeat(24)));
  UUID.lastIndex = 0;
  if (out !== value && !/\s/.test(out)) return /^https?:/.test(out) && !KEEP.test(out) ? out.replace(/(\/)[^/?#]*[A-Z%][^/?#]*(?=-0e0e|-[0-9a-f]{32}|\.\w{2,4}(?:[?#]|$))/g, "$1ornek") : out;
  if (KEEP.test(value)) return out;
  // A word of the site's own language (a type, a state, a colour) stays; what a person wrote does not.
  return /^[a-z][a-z0-9_.:/%-]*$/.test(value) || value.length < 2 || /^[\d.,:%-]+$/.test(value) ? out : words(value);
}
const tryJson = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};
/** Objects whose keys are data (ids, names of properties): their shape is a map. */
const MAPS = new Set(["schema", "properties", "recordMap.*", "options"]);
function invent(value) {
  if (typeof value === "string") return text(value);
  if (typeof value === "number") return value > 1e11 && value < 1e13 ? 1767225600000 + (value % 86400000) : value;
  if (Array.isArray(value)) return value.slice(0, value.every((one) => typeof one === "string") ? 200 : 12).map(invent);
  // What the site has worked out about the person (their profile, their habits) is no part of any command.
  if (value && typeof value === "object" && typeof value.settings === "object" && "persona" in value.settings) return { ...invent({ ...value, settings: {} }), settings: { time_zone: "Europe/Lisbon", locale: "en-US" } };
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, one]) => [/^[A-Za-z_$][\w.$-]*$/.test(key) && key.length < 32 && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(key) ? key : text(key), /domain$/i.test(key) && typeof one === "string" ? "example" : invent(one)]));
  return value;
}
/** The shape of an answer, with a map wherever the keys are data. */
function shape(value, way = "") {
  if (Array.isArray(value)) return value.length ? [value.map((one) => shape(one, `${way}[]`)).reduce(mergeShapes)] : [];
  if (!value || typeof value !== "object") return shapeOf(value);
  const entries = Object.entries(value);
  const last = way.split(".").pop();
  const isMap = entries.length > 0 && (MAPS.has(last) || (/recordMap\.\w+$/.test(way) && last !== "recordMap") || entries.every(([key]) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(key)));
  if (isMap && !(last === "properties" && way.includes("shape"))) return { "*": entries.map(([, one]) => shape(one, `${way}.*`)).reduce(mergeShapes) };
  return Object.fromEntries(entries.map(([key, one]) => [key, shape(one, way ? `${way}.${key}` : key)]));
}

mkdirSync(folder, { recursive: true });
const done = new Set();
for (const line of sent) {
  const id = names[line.operation] ?? line.operation;
  const path = join(folder, `${id}.json`);
  if (done.has(id)) continue;
  done.add(id);
  if (existsSync(path) && !own.includes("--force")) {
    process.stdout.write(`${id}: exists\n`);
    continue;
  }
  const said = answers.find((one) => one.operation === line.operation)?.data;
  if (said === undefined) {
    process.stdout.write(`${id}: no accepted answer, nothing written\n`);
    continue;
  }
  const isText = typeof said === "string";
  const body = invent(said);
  const fixture = {
    fixture_version: 1,
    id,
    feature: `${group}: ${command.slice(0, 2).join(" ")}`,
    captured_at: new Date().toISOString().slice(0, 10) + "T00:00:00Z",
    request: { method: line.method, origin: origins[line.host], path: line.template, query: line.query, discriminator: line.discriminator, headers: line.headers.filter((name) => name !== "user-agent"), effect: line.write ? "write" : "read", body: { kind: line.body_kind === "bytes" ? "binary" : line.body_kind, shape: line.body } },
    response: { status: 200, headers: { "content-type": isText ? "text/plain; charset=utf-8" : "application/json" }, body_kind: isText ? "text" : "json", body, shape: isText ? null : shape(body) },
  };
  writeFileSync(path, `${JSON.stringify(fixture, null, 2)}\n`);
  process.stdout.write(`${id}: written (${JSON.stringify(body).length} characters)\n`);
}
