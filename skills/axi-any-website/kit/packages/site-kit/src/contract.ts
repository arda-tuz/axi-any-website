import { rmSync } from "node:fs";
import { join } from "node:path";
import { fail } from "./errors.ts";
import { getInvocation } from "./invocation.ts";
import { isDict } from "./json.ts";
import { KIT_VERSION } from "./kit-version.ts";
import { driftHelp, type Site } from "./site.ts";
import { driftDir, listDriftReports, writeJsonAtomic } from "./state.ts";

/**
 * Contract drift = the site answered, but not in the form this tool was built against. Detection
 * costs nothing on the happy path: every check runs in memory on an answer the command needed
 * anyway. Only when a check fails is a report written and `<SITE>_CHANGED` raised, and that code
 * is the single trigger of the maintain skill.
 *
 * A shape says which types a JSON value has and nothing about its content; the grammar is
 * specified in docs/fixture-format.md ("Shapes") and this file is its reference implementation.
 */
export type Shape = string | Shape[] | { [key: string]: Shape };

const KINDS = ["array", "boolean", "null", "number", "object", "string"] as const;
type Kind = (typeof KINDS)[number];

const isKindUnion = (shape: Shape): shape is string => typeof shape === "string";
const isArrayShape = (shape: Shape): shape is Shape[] => Array.isArray(shape);
const isObjectShape = (shape: Shape): shape is { [key: string]: Shape } => typeof shape === "object" && !Array.isArray(shape);

function kindsOf(shape: Shape): Kind[] {
  if (isArrayShape(shape)) return ["array"];
  if (isObjectShape(shape)) return ["object"];
  return shape.split("|").filter((k): k is Kind => (KINDS as readonly string[]).includes(k));
}

const optional = (key: string): boolean => key.endsWith("?");
const bare = (key: string): string => (optional(key) ? key.slice(0, -1) : key);

/**
 * A map: an object whose keys are data (ids, names a user chose, dates), not field names. Its
 * shape has the single key `*`, whose value is the merge of the shapes of all its values; no key
 * is required. See docs/fixture-format.md, "Maps".
 */
export const MAP_KEY = "*";
export const isMapShape = (shape: Shape): shape is { "*": Shape } => isObjectShape(shape) && Object.keys(shape).length === 1 && MAP_KEY in shape;
const mapOf = (shapes: Shape[]): Shape => ({ [MAP_KEY]: shapes.length ? shapes.reduce(mergeShapes) : "null" });

/** A key that is an id and not a field name: only digits, a UUID, a long hex string, or a long string of mixed digits and letters. */
const ID_KEY = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|(?=[0-9a-z]*\d)(?=[0-9a-z]*[a-z])[0-9a-z]{12,})$/i;
const idKeys = (keys: string[]): boolean => keys.length >= 2 && keys.every((key) => ID_KEY.test(key));

/**
 * A shape as the kit reads it wherever it comes from: an object shape whose keys all look like
 * ids is a map, also when its writer listed them as fields (a contract must not require the ids
 * one capture happened to hold).
 */
export function normalizeShape(shape: Shape): Shape {
  if (isArrayShape(shape)) return shape.map(normalizeShape);
  if (!isObjectShape(shape)) return shape;
  const entries = Object.entries(shape).map(([key, value]) => [key, normalizeShape(value)] as const);
  if (!isMapShape(shape) && idKeys(entries.map(([key]) => bare(key)))) return mapOf(entries.map(([, value]) => value));
  return Object.fromEntries(entries);
}

/** Types only, never content: no lengths, no counts, no values. */
export function shapeOf(value: unknown): Shape {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) {
    if (value.length === 0) return [];
    return [value.map(shapeOf).reduce(mergeShapes)];
  }
  if (isDict(value)) {
    const keys = Object.keys(value).filter((key) => !optional(key));
    if (idKeys(keys)) return mapOf(keys.map((key) => shapeOf(value[key])));
    const out: { [key: string]: Shape } = {};
    for (const key of keys) out[key] = shapeOf(value[key]);
    return out;
  }
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "null";
}

export function mergeShapes(a: Shape, b: Shape): Shape {
  // A map merged with a map or with an object stays a map: the object's values are values of the map.
  if ((isMapShape(a) && isObjectShape(b)) || (isMapShape(b) && isObjectShape(a))) return mapOf([...Object.values(a as { [key: string]: Shape }), ...Object.values(b as { [key: string]: Shape })]);
  if (isObjectShape(a) && isObjectShape(b)) {
    const out: { [key: string]: Shape } = {};
    const read = (shape: { [key: string]: Shape }): Map<string, { shape: Shape; optional: boolean }> =>
      new Map(Object.entries(shape).map(([key, value]) => [bare(key), { shape: value, optional: optional(key) }]));
    const left = read(a);
    const right = read(b);
    for (const key of new Set([...left.keys(), ...right.keys()])) {
      const l = left.get(key);
      const r = right.get(key);
      if (l && r) out[l.optional || r.optional ? `${key}?` : key] = mergeShapes(l.shape, r.shape);
      else out[`${key}?`] = (l ?? r)?.shape as Shape;
    }
    return out;
  }
  if (isArrayShape(a) && isArrayShape(b)) {
    if (a.length === 0) return b;
    if (b.length === 0) return a;
    return [mergeShapes(a[0] as Shape, b[0] as Shape)];
  }
  if (a === "null" && !isKindUnion(b)) return b;
  if (b === "null" && !isKindUnion(a)) return a;
  if (isKindUnion(a) && isKindUnion(b) && a === b) return a;
  return [...new Set([...kindsOf(a), ...kindsOf(b)])].sort().join("|");
}

export interface Violation {
  /** Where: "items[].price", "" for the top. */
  path: string;
  problem: "missing" | "kind";
  expected: string;
  observed: string;
}

const describeShape = (shape: Shape): string => (isArrayShape(shape) ? "array" : isObjectShape(shape) ? "object" : shape);

/**
 * Does `value` (a shape) conform to `contract`? Deliberately tolerant, because a contract comes
 * from few samples: null and an empty array say nothing, added keys are not a break. What counts:
 * a key the contract requires is gone, or a kind changed.
 */
export function conforms(value: Shape, contract: Shape, path = ""): Violation[] {
  if (value === "null" || contract === "null") return [];
  if (isArrayShape(value) && isArrayShape(contract)) {
    if (value.length === 0 || contract.length === 0) return [];
    return conforms(value[0] as Shape, contract[0] as Shape, `${path}[]`);
  }
  if (isObjectShape(value) && isMapShape(contract)) {
    // Every value of the object must fit the map's value shape; which keys there are is data.
    return Object.entries(value).flatMap(([key, shape]) => conforms(shape, contract[MAP_KEY], isMapShape(value) ? `${path}.*` : path ? `${path}.${bare(key)}` : bare(key)));
  }
  if (isMapShape(value) && isObjectShape(contract)) {
    // The answer's keys all look like ids and the contract names fields: the fields it requires are not there.
    return Object.entries(contract)
      .filter(([key]) => !optional(key))
      .map(([key, shape]) => ({ path: path ? `${path}.${key}` : key, problem: "missing" as const, expected: describeShape(shape), observed: "absent" }));
  }
  if (isObjectShape(value) && isObjectShape(contract)) {
    const have = new Map(Object.entries(value).map(([key, shape]) => [bare(key), { shape, optional: optional(key) }]));
    const violations: Violation[] = [];
    for (const [key, shape] of Object.entries(contract)) {
      const name = bare(key);
      const at = path ? `${path}.${name}` : name;
      const found = have.get(name);
      if (!found || (found.optional && !optional(key))) {
        if (!optional(key)) violations.push({ path: at, problem: "missing", expected: describeShape(shape), observed: found ? "present in some elements only" : "absent" });
        if (!found) continue;
      }
      violations.push(...conforms(found.shape, shape, at));
    }
    return violations;
  }
  const valueKinds = kindsOf(value).filter((k) => k !== "null");
  const allowed = new Set(kindsOf(contract));
  if (valueKinds.every((k) => allowed.has(k))) return [];
  return [{ path, problem: "kind", expected: describeShape(contract), observed: describeShape(value) }];
}

/** Keys the value has and the contract does not: never a failure, worth a note in `doctor`. */
export function addedKeys(value: Shape, contract: Shape, path = ""): string[] {
  if (isArrayShape(value) && isArrayShape(contract) && value.length && contract.length) return addedKeys(value[0] as Shape, contract[0] as Shape, `${path}[]`);
  if (!isObjectShape(value) || !isObjectShape(contract)) return [];
  // The keys of a map are data: none of them is "added". What is new inside its values still is.
  if (isMapShape(contract)) return [...new Set(Object.values(value).flatMap((shape) => addedKeys(shape, contract[MAP_KEY], `${path}.*`)))];
  if (isMapShape(value)) return [];
  const known = new Map(Object.entries(contract).map(([key, shape]) => [bare(key), shape]));
  const added: string[] = [];
  for (const [key, shape] of Object.entries(value)) {
    const name = bare(key);
    const at = path ? `${path}.${name}` : name;
    const expected = known.get(name);
    if (expected === undefined) added.push(at);
    else added.push(...addedKeys(shape, expected, at));
  }
  return added;
}

/**
 * What a command relies on in an answer, as paths: `total:number`, `items[]`, `items[].id`,
 * `items[].author.name:string`, `counts.*:number`. `[]` means "in every element", `*` "in every
 * value of a map"; the optional `:kinds` names the kinds the value may have. Null, an empty array
 * and an empty map pass (nothing is known).
 */
export function checkRequires(value: unknown, requires: readonly string[]): Violation[] {
  const violations: Violation[] = [];
  for (const requirement of requires) {
    const colon = requirement.lastIndexOf(":");
    const path = colon === -1 ? requirement : requirement.slice(0, colon);
    const kinds = colon === -1 ? undefined : requirement.slice(colon + 1);
    const steps = path.split(".").filter(Boolean);
    const walk = (current: unknown, index: number, seen: string): void => {
      if (current === null || current === undefined) return;
      const step = steps[index];
      if (step === undefined) {
        if (kinds && conforms(shapeOf(current), kinds).length > 0) violations.push({ path: seen, problem: "kind", expected: kinds, observed: describeShape(shapeOf(current)) });
        return;
      }
      if (step === MAP_KEY) {
        // Every value of a map (`by_id.*.name`); an empty map says nothing.
        if (!isDict(current)) return void violations.push({ path: seen, problem: "kind", expected: "object", observed: describeShape(shapeOf(current)) });
        for (const element of Object.values(current).slice(0, 50)) {
          const before = violations.length;
          walk(element, index + 1, `${seen}.*`);
          if (violations.length > before) break;
        }
        return;
      }
      const each = step.endsWith("[]");
      const key = each ? step.slice(0, -2) : step;
      let next: unknown = current;
      const here = key ? (seen ? `${seen}.${key}` : key) : seen;
      if (key) {
        if (!isDict(current)) return void violations.push({ path: seen, problem: "kind", expected: "object", observed: describeShape(shapeOf(current)) });
        if (!(key in current)) return void violations.push({ path: here, problem: "missing", expected: each ? "array" : (kinds ?? "present"), observed: "absent" });
        next = current[key];
      }
      if (!each) return walk(next, index + 1, here);
      if (next === null || next === undefined) return;
      if (!Array.isArray(next)) return void violations.push({ path: here, problem: "kind", expected: "array", observed: describeShape(shapeOf(next)) });
      // A bounded sample keeps the check free on long lists; one broken element in the first rows is enough to notice.
      for (const element of next.slice(0, 50)) {
        const before = violations.length;
        walk(element, index + 1, `${here}[]`);
        if (violations.length > before) break;
      }
    };
    walk(value, 0, "");
  }
  return violations;
}

export interface DriftDetail {
  /** Operation id or page path the answer came from. */
  where: string;
  expected: string;
  /** Anything describing what came back; the report stores its shape, which is what a contract is compared with. */
  observed?: unknown;
  httpStatus?: number;
  violations?: Violation[];
}

const MAX_REPORTS = 20;

/** Write a drift report (the shape of what came back) and raise `<SITE>_CHANGED`. */
export function reportDrift(site: Site, check: string, detail: DriftDetail): never {
  const when = new Date().toISOString();
  const slug = check.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "check";
  const file = join(driftDir(site), `${when.replace(/[:.]/g, "-")}-${slug}.json`);
  let saved: string | undefined;
  try {
    writeJsonAtomic(file, {
      tool: `${site.bin} ${site.version}`,
      kit: KIT_VERSION,
      when,
      check,
      where: detail.where,
      expected: detail.expected,
      httpStatus: detail.httpStatus,
      violations: detail.violations,
      observedShape: shapeOf(detail.observed),
      // The command line that ran into it, so the maintain flow can run it again.
      invocation: getInvocation(),
    });
    saved = file;
    for (const old of listDriftReports(site).slice(MAX_REPORTS)) rmSync(old, { force: true });
  } catch {
    // Reporting must never mask the drift error itself.
  }
  const first = detail.violations?.[0];
  const what = first ? ` (${first.path || "the answer"}: expected ${first.expected}, ${first.observed})` : "";
  fail(site.changedCode, `${site.name} changed: ${check}${what}`, [...driftHelp(site), ...(saved ? [`Drift report: ${saved}`] : [])]);
}

/** Assert an invariant of an answer; when it does not hold, that is drift, not a user error. */
export function expectShape(site: Site, ok: unknown, check: string, detail: () => DriftDetail): asserts ok {
  if (!ok) reportDrift(site, check, detail());
}

/** Check an answer against the paths a command relies on; raises `<SITE>_CHANGED` with a report when one is gone. */
export function expectRequires(site: Site, where: string, value: unknown, requires: readonly string[]): void {
  const violations = checkRequires(value, requires);
  if (violations.length) reportDrift(site, `${where} no longer has what the tool reads`, { where, expected: requires.join(", "), observed: value, violations });
}
