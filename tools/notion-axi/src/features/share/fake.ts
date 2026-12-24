import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";

/** What the tests of sharing, people, workspace and account have in common: the page's database, its transactions, and the people in it. */
export type Json = Record<string, any>;
export const ME = "0e0e70ff-6bc8-48e0-8cd0-6c882077435f";
export const SPACE = "0e0e18de-293e-4f2a-8292-b63833aea3a4";
const id = (n: number): string => `0e0e0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ANN = id(1);
export const BOB = id(2);
export const GUEST = id(3);
export const NEW = id(4);
export const GROUP = id(10);
export const TEAM = id(11);
export const HOME = id(20);
export const PLAN = id(21);
export const SECRET = id(22);
export const TABLE = id(23);
export const FORM = id(24);
export const FORM_VIEW = id(25);
export const DOMAIN = "0e0ec3e7-de8a-416d-8263-20b38e553a80";

export interface Desk {
  /** Records by table and id. */
  tables: Record<string, Record<string, Json>>;
  people: Json[];
  /** Every change a transaction made, in order. */
  changes: Json[];
  next: () => string;
}

/** By the fake a group was given, not by its fixtures: in the run of the whole project the running file's group gets a fake of its own, and with it a desk no neighbour has changed. */
const desks = new WeakMap<Fake, Desk>();
export const refuses = (status: number, name: string, message: string): FakeResponse => ({ status, body: { errorId: id(999), name, debugMessage: message, message, clientData: { type: name, message } } });

const page = (one: string, title: string, parent: string, more: Json = {}): Json => ({ id: one, version: 1, type: "page", properties: { title: [[title]] }, parent_id: parent, parent_table: parent === SPACE ? "space" : "block", alive: true, space_id: SPACE, created_time: 1767225600000, ...more });

/** An item of a permission list: one for each person, group, teamspace, and kind of access. */
const sameItem = (a: Json, b: Json): boolean => ["type", "user_id", "group_id", "team_id", "bot_id", "domain"].every((key) => a[key] === b[key]);

function change(record: Json, command: string, path: string[], args: any): void {
  let at = record;
  for (const key of path.slice(0, -1)) at = at[key] ??= {};
  const last = path.at(-1);
  const list = (): any[] => (last === undefined ? [] : (at[last] ??= []));
  const drop = (one: any): void => void (last !== undefined && (at[last] = list().filter((held) => held !== one && held?.id !== (one ?? {}).id)));
  if (command === "update" || command === "shallowMerge") Object.assign(last === undefined ? at : (at[last] ??= {}), args);
  else if (command === "set") last === undefined ? Object.assign(at, args) : (at[last] = args);
  else if (command === "setPermissionItem") {
    const left = list().filter((item) => !sameItem(item, args));
    at[last as string] = args.role === "none" ? left : [...left, args];
  } else if (command === "setSingletonPermissionItem") {
    const left = list().filter((item) => item.type !== args.singletonPermissionItem.type);
    at[last as string] = args.set ? [...left, args.singletonPermissionItem] : left;
  } else if (command === "listRemove") drop(args);
  else if (command === "listAfter" || command === "listBefore") command === "listAfter" ? list().push(args) : list().unshift(args);
  else throw new Error(`the fake knows no ${command}`);
}

/** The map of records as the site sends it. */
export const mapOf = (desk: Desk, wanted: Array<[string, string]>): Json => {
  const map: Json = { __version__: 3 };
  for (const [table, one] of wanted) {
    const record = desk.tables[table]?.[one];
    if (record) (map[table] ??= {})[one] = { spaceId: SPACE, value: { value: record, role: "editor" } };
  }
  return map;
};

export function deskOf(fake: Fake): Desk {
  const had = desks.get(fake);
  if (had) return had;
  let made = 100;
  const desk: Desk = {
    changes: [],
    next: () => id(++made),
    people: [
      { type: "person", id: ME, name: "Sample Reader", email: "reader@example.com" },
      { type: "person", id: ANN, name: "Ann Page", email: "ann@example.com" },
      { type: "person", id: BOB, name: "Bob Block", email: "bob@example.com" },
      { type: "person", id: GUEST, name: "Gus Guest", email: "gus@example.org" },
    ],
    tables: {
      block: {
        [HOME]: page(HOME, "Home base", SPACE, { permissions: [{ type: "user_permission", user_id: ME, role: "editor" }, { type: "user_permission", user_id: ANN, role: "read_and_write" }] }),
        [PLAN]: page(PLAN, "Project plan", HOME),
        [SECRET]: page(SECRET, "Kept apart", HOME, { permissions: [{ type: "user_permission", user_id: ME, role: "editor" }, { type: "group_permission", group_id: GROUP, role: "reader" }, { type: "restricted_permission" }] }),
        [TABLE]: page(TABLE, "Survey", HOME, { type: "collection_view_page", view_ids: [FORM_VIEW] }),
        [FORM]: page(FORM, "Survey form", TABLE, { type: "form", format: { form_config: {} } }),
      },
      collection_view: { [FORM_VIEW]: { id: FORM_VIEW, name: "Answers", type: "form_editor", format: { form_block_pointer: { id: FORM, table: "block", spaceId: SPACE } } } },
      space_permission_group: { [GROUP]: { id: GROUP, name: "Design" } },
      team: { [TEAM]: { id: TEAM, name: "Makers", description: "What we make", settings: { visibility: "space_members", space_member_join_access: "self_join", invite_access: "team_members" }, permissions: [{ type: "explicit_team_owner_permission", team_id: TEAM, role: "editor" }, { type: "explicit_team_permission", team_id: TEAM, role: "read_and_write" }, { type: "space_permission", role: "reader" }], membership: [{ type: "owner", user_id: ME, entity_type: "user" }] } },
      site: {},
    },
  };
  desks.set(fake, desk);
  const there = (one: string): boolean => fake.fixtures.some((fixture) => fixture.id === one);
  const answer = (one: string, handler: (body: Json, request: FakeRequest) => FakeResponse | undefined): void => {
    if (there(one)) fake.handle(one, (request) => handler(request.body as Json, request));
  };
  answer("records", ({ requests }) => ({ body: { recordMap: mapOf(desk, requests.map(({ pointer }: Json) => [pointer.table, pointer.id])) }, unchecked: true }));
  answer("transact", ({ transactions }) => {
    for (const { operations } of transactions) {
      for (const { pointer, command, path, args } of operations) {
        const table = (desk.tables[pointer.table] ??= {});
        desk.changes.push({ table: pointer.table, id: pointer.id, command, path, args });
        change((table[pointer.id] ??= { id: pointer.id }), command, path, structuredClone(args));
      }
    }
    return { body: {} };
  });
  answer("mcp-users", () => {
    const structuredContent = { results: desk.people.filter((one) => !one.unlisted), has_more: false };
    return { body: { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent } }, unchecked: true };
  });
  return desk;
}

export default function install(fake: Fake): Desk & { sites: () => Json[]; requests: Json[]; domains: Json[]; invited: Json[] } {
  const desk = deskOf(fake);
  const state = {
    ...desk,
    invited: [] as Json[],
    domains: [{ id: DOMAIN, name: "example", type: "default" }] as Json[],
    requests: [{ id: id(40), version: 1, type: "block_access", status: "pending", for_actor_id: BOB, message: "For the review", created_time: 1767225600000, attributes: { permission_records_and_roles: [{ id: PLAN, table: "block", role: "comment_only" }] } }] as Json[],
    sites: (): Json[] => Object.values(desk.tables.block as Json).filter((one: Json) => one.permissions?.some((item: Json) => item.type === "public_permission")),
  };
  const mcp = (structuredContent: Json): FakeResponse => ({ body: { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent } }, unchecked: true });
  const publicItem = (one: Json): Json => one.permissions.find((item: Json) => item.type === "public_permission");
  fake.handle("share-tree", ({ body }) => {
    const wanted: Array<[string, string]> = [];
    for (let at: Json | undefined = desk.tables.block?.[(body as Json).page.id]; at; at = desk.tables[at.parent_table]?.[at.parent_id]) wanted.push([at.type ? "block" : "team", at.id]);
    return { body: { cursors: [], recordMap: mapOf(desk, wanted) }, unchecked: true };
  });
  fake.handle("share-published", ({ body }) => {
    const { type } = body as Json;
    const fits = (one: Json): boolean => (type === "publicShareLinks" ? publicItem(one).is_public_share_link === true : publicItem(one).is_site === true && (one.type === "form") === (type === "forms"));
    const held = state.sites().filter(fits);
    const edits = Object.fromEntries(held.slice(0, 1).map((one) => [one.id, { timestamp: 1767225600000, authors: [], permission_data: publicItem(one) }]));
    return { body: { publishedEdits: edits, recordMap: mapOf(desk, held.flatMap((one): Array<[string, string]> => [["block", one.id], ["site", one.format?.site_id]])) }, unchecked: true };
  });
  fake.handle("share-domains", (_, fixture) => ({ body: { results: [{ ...(fixture.response.body as Json).results[0], publicDomains: state.domains }] } }));
  fake.handle("share-domain-sites", () => ({ body: { publishedSitesCount: state.sites().filter((one) => publicItem(one).is_site).length, publishedSitesWithAccess: [] } }));
  fake.handle("share-requests", () => ({ body: { accessRequestIds: state.requests.map((one) => one.id), hasMore: false, recordMap: { __version__: 3, access_request: Object.fromEntries(state.requests.map((one) => [one.id, { spaceId: SPACE, value: { value: one, role: "reader" } }])), ...mapOf(desk, [["block", PLAN]]) } }, unchecked: true }));
  fake.handle("share-resolve", ({ body }) => {
    const { accessRequestId } = body as Json;
    if (!state.requests.some((one) => one.id === accessRequestId)) return refuses(400, "ValidationError", "Access request not found");
    state.requests = state.requests.filter((one) => one.id !== accessRequestId);
    return { body: {} };
  });
  fake.handle("share-new-user", ({ body }) => {
    desk.people.push({ type: "person", id: NEW, name: "", email: (body as Json).email });
    return { body: { userId: NEW } };
  });
  fake.handle("share-invite", ({ body }) => {
    state.invited.push(body as Json);
    return { body: { inviteIds: (body as Json).invitees.map(() => desk.next()) } };
  });
  fake.handle("share-slug", ({ body }) => {
    const { blockId, slug } = body as Json;
    if (!/^[a-z0-9-]+$/.test(slug)) return refuses(400, "slug_invalid", `Sorry, ${slug} is not a valid slug.`);
    ((desk.tables.block as Json)[blockId].format ??= {}).slug = slug;
    return { body: {} };
  });
  fake.handle("share-domain-new", ({ body }) => void state.domains.push({ id: desk.next(), name: (body as Json).domainName, type: (body as Json).domainType }));
  fake.handle("share-domain-name", ({ body }) => void ((state.domains.find((one) => one.id === (body as Json).domainId) as Json).name = (body as Json).domainName));
  fake.handle(["share-domain-delete", "share-domain-move"], ({ body }) => {
    const { domainId, domainIdToBeDeleted } = body as Json;
    state.domains = state.domains.filter((one) => one.id !== (domainId ?? domainIdToBeDeleted));
    return { body: {} };
  });
  fake.handle("share-groups", ({ body }) => mcp({ results: Object.values(desk.tables.space_permission_group as Json).filter((one: Json) => one.name.toLowerCase().includes(((body as Json).params.arguments.query ?? "").toLowerCase())).map((one: Json) => ({ id: `space_permission_group-${one.id}`, name: one.name })), hasMore: false }));
  fake.handle("share-teams", ({ body }) => mcp({ joinedTeams: Object.values(desk.tables.team as Json).filter((one: Json) => one.name.toLowerCase().includes(((body as Json).params.arguments.query ?? "").toLowerCase())).map((one: Json) => ({ type: "team", id: one.id, name: one.name, role: "owner" })), otherTeams: [], hasMore: false }));
  return state;
}
