import type { Fake } from "axi-site-kit/testing";
import database, { type Notion } from "../db/fake.ts";

type Json = any;

/** Requests of the group `db` that this group sends too: a group's own run has only its own fixtures, so they stand here under other ids. */
const OWN: Record<string, string> = { "mcp-create-view": "view-create", "rest-view": "view-saved", "rest-rows": "view-rows", "query-collection": "view-count" };

/** The small Notion of the group `db`, for this group's requests, with the changes only this group makes. */
export default function install(fake: Fake): Notion {
  const site = new Set(fake.fixtures.filter((one) => !one.dir?.includes("features")).map((one) => one.id));
  const world = database({ ...fake, handle: (ids, handler) => fake.handle([ids].flat().map((id) => OWN[id] ?? (site.has(id) ? id : "")).filter(Boolean), handler) });
  const { sent } = world;
  const viewAt = (id: string): Json => world.records.collection_view?.[id];
  const last = (path: string): string => path.split("/")[3] as string;
  const gone = { status: 404, body: { object: "error", status: 404, code: "object_not_found", message: "Could not find view" }, unchecked: true };
  fake.handle("mcp-update-view", ({ body }) => {
    const { view_id: id, name, configure } = (body as Json).params.arguments;
    const view = viewAt(id);
    if (!view) return undefined;
    sent.push({ of: "mcp", body: (body as Json).params.arguments });
    if (name !== undefined) view.name = name;
    if (configure) view.saved.dsl = [view.saved.dsl, configure].filter(Boolean).join("; ");
    const said = { result: `Updated view "${view.name}"\n\n${world.printed(view)}` };
    return { body: { result: { content: [{ type: "text", text: JSON.stringify(said) }], structuredContent: said }, jsonrpc: "2.0", id: 1 }, unchecked: true };
  });
  fake.handle("rest-view-update", ({ path, body }) => {
    const view = viewAt(last(path));
    if (!view) return gone;
    sent.push({ of: "rest", body });
    const { name, ...saved } = body as Json;
    if (name !== undefined) view.name = name;
    Object.assign(view.saved, saved);
    return { body: world.restView(view), unchecked: true };
  });
  fake.handle("rest-view-create", ({ body }) => {
    const { database_id: database, data_source_id: source, name, type, ...saved } = body as Json;
    sent.push({ of: "create", body });
    return { body: world.restView(world.addView(database, source, name, type, saved)), unchecked: true };
  });
  fake.handle("rest-view-delete", ({ path }) => {
    const view = viewAt(last(path));
    if (!view) return gone;
    const { records } = world;
    const block = records.block?.[view.parent_id];
    block.view_ids = block.view_ids.filter((one: string) => one !== view.id);
    delete records.collection_view?.[view.id];
    return { body: { object: "view", id: view.id, type: view.type, parent: { type: "database_id", database_id: view.parent_id }, request_id: "r" }, unchecked: true };
  });
  return world;
}
