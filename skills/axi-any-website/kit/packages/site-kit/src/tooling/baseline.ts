import { existsSync } from "node:fs";
import { mergeShapes, type Shape } from "../contract.ts";
import { fixtureBacks, identityText, loadFixtures, operationOrigin, spotShape, type Fixture } from "../fixtures.ts";
import type { Operation } from "../http.ts";
import { fixtureDirs } from "../layout.ts";
import { baselinePath, EMPTY_SURFACE, readBaseline, writeBaseline, type Baseline, type BaselineOperation } from "../surface.ts";
import { report, type SkillProject } from "./project.ts";

/**
 * `site-kit baseline`: build the `operations` half of `contract/baseline.json` from the declared
 * operations and the fixtures that back them: for each operation its identity, the ids of its
 * fixtures and the merge of their response shapes. `doctor` compares live answers with these.
 * The `surface` half is recorded from the live site by `<bin> discover --write` and is kept as it is.
 * With `--check` nothing is written and a baseline that no longer follows the fixtures fails.
 */
export function buildOperations(project: SkillProject, root: string): Record<string, BaselineOperation> {
  const site = project.api.site;
  const fixtures = loadFixtures(fixtureDirs(root));
  const operations: Record<string, BaselineOperation> = {};
  for (const [id, op] of Object.entries<Operation>(project.api.operations)) {
    const mine = fixtures.filter((fixture) => fixtureBacks(site, op, fixture));
    const good = mine.filter((f) => f.response.status < 300);
    const shapes = op.kind === "page-data" ? pageShapes(op, good) : good.filter((f) => f.response.shape !== null).map((f) => f.response.shape as Shape);
    operations[id] = {
      identity: identityText(op.method, operationOrigin(site, op), op.path, op.discriminator),
      response: shapes.length ? shapes.reduce(mergeShapes) : null,
      fixtures: mine.map((f) => f.id),
    };
  }
  return operations;
}

/**
 * The contract of a page-data operation: one object with the operation's own spot names as keys,
 * each with the shape a page fixture records for that spot (`"null"`, which says nothing, for a
 * spot no fixture records: `verify-params` fails for it).
 */
function pageShapes(op: Operation, fixtures: Fixture[]): Shape[] {
  return fixtures
    .filter((fixture) => fixture.response.page)
    .map((fixture) => Object.fromEntries(Object.entries(op.data ?? {}).map(([name, spot]) => [name, spotShape(fixture, spot) ?? "null"])));
}

export function runBaseline(root: string, project: SkillProject, check: boolean): void {
  const operations = buildOperations(project, root);
  const existing: Baseline | undefined = existsSync(baselinePath(root)) ? readBaseline(root) : undefined;
  if (check) {
    const same = existing !== undefined && JSON.stringify(existing.operations) === JSON.stringify(operations);
    return report("baseline freshness", same ? [] : ["contract/baseline.json does not follow the operations and fixtures"], `${Object.keys(operations).length} operation contracts match the fixtures`, ["Run `npm run baseline`"]);
  }
  writeBaseline(root, { baseline_version: 1, site: project.api.site.name, operations, surface: existing?.surface ?? EMPTY_SURFACE });
  process.stdout.write(`wrote contract/baseline.json (${Object.keys(operations).length} operations)\n`);
}
