import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { loadFixtures } from "../fixtures.ts";
import { fixtureDirs } from "../layout.ts";
import { report } from "./project.ts";

/**
 * verify-fixtures: no item of a fixture's answer has the same number in two fields. When likes and
 * reposts are both 7, a command that prints one for the other passes every test, and no other check
 * can see it. 0 and 1 are left out (they are often switches), and so are ids, which may well be the
 * same thing named twice. `--fix` gives the later field a number no other field of the answer has.
 */
const ID = /(?:^|_)(?:id|nr|uid)$|I[dD]$/;
const counts = (key: string, value: unknown): value is number => typeof value === "number" && value !== 0 && value !== 1 && !ID.test(key);

interface Pair {
  item: Record<string, unknown>;
  path: string;
  /** The field that has its number from an earlier one. */
  key: string;
  first: string;
}

function pairs(value: unknown, path = "", found: Pair[] = []): Pair[] {
  if (Array.isArray(value)) for (const item of value) pairs(item, `${path}[]`, found);
  else if (value !== null && typeof value === "object") {
    const item = value as Record<string, unknown>;
    const by = new Map<number, string>();
    for (const [key, own] of Object.entries(item)) {
      if (counts(key, own)) {
        const first = by.get(own);
        if (first === undefined) by.set(own, key);
        else found.push({ item, path, key, first });
      }
      pairs(own, path ? `${path}.${key}` : key, found);
    }
  }
  return found;
}

function numbers(value: unknown, all = new Set<number>()): Set<number> {
  if (typeof value === "number") all.add(value);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) numbers(item, all);
  return all;
}

export function verifyFixtures(root: string, fix: boolean): void {
  const problems: string[] = [];
  let changed = 0;
  let read = 0;
  for (const fixture of loadFixtures(fixtureDirs(root))) {
    if (fixture.response.bodyKind !== "json") continue;
    read++;
    const file = join(fixture.dir ?? join(root, "fixtures"), `${fixture.id}.json`);
    const document = JSON.parse(readFileSync(file, "utf8")) as { response: { body?: unknown } };
    const found = pairs(document.response.body);
    if (found.length === 0) continue;
    if (!fix) {
      const where = [...new Set(found.map((pair) => `${pair.path || "the answer"}: ${pair.first} and ${pair.key} are both ${String(pair.item[pair.key])}`))];
      problems.push(`${relative(root, file)}: ${where.slice(0, 5).join("; ")}${where.length > 5 ? `; and ${where.length - 5} more` : ""}`);
      continue;
    }
    const taken = numbers(document.response.body);
    for (const { item, key } of found) {
      let next = item[key] as number;
      // The neighbour of the old number: of the same size, so a time stays a time.
      while (taken.has(next)) next++;
      taken.add(next);
      item[key] = next;
    }
    writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`);
    changed++;
  }
  report("verify-fixtures", problems, fix && changed ? `${changed} fixtures were given distinct numbers: run the tests, one may expect an old number` : `${read} JSON fixtures: no item has the same number in two fields`, [
    "A command that prints one field for the other would pass every test: give the fields different numbers",
    "`npx site-kit verify-fixtures --fix` does it",
  ]);
}
