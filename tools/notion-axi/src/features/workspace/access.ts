import { at, cursorView, dict, dicts, defineWrite, fail, flagInt, flagString, isAxiError, listView, str, strings, usage, view, type Command, type Dict } from "axi-site-kit";
import { userId, users } from "../../props.ts";
import { recordsOf, time } from "../../records.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api as shared } from "../../api.ts";
import { api } from "./api.ts";
import { BIN, known, PAGE, short } from "./space.ts";

const names = async (): Promise<(id: unknown) => string> => {
  const all = await users().catch(() => []);
  return (id) => all.find((one) => one.id === id)?.name || (id ? short(str(id)) : "-");
};

interface Connection {
  kind: "mcp" | "token" | "integration" | "service";
  id: string;
  /** What output calls it and a command takes: the key of a program is a list in JSON. */
  handle: string;
  name: string;
  people: string[];
  since: unknown;
  used: unknown;
  state: string;
}

async function connections(): Promise<Connection[]> {
  const { id: spaceId } = await currentWorkspace();
  const none = (): Dict => ({});
  const [clients, tokens, bots, services] = await Promise.all([
    api.call("space-clients", { body: { spaceId, supportsPersonalAccessTokenGroups: true, supportsDirectIntegrationGroups: true, supportsDistinctLoopbackRegistrations: true } }).then(dict),
    api.call("space-tokens", { body: { spaceId, limit: 100 } }).then(dict, none),
    api.call("space-bots", { body: { spaceId, type: "guest", visibility: "connections_menu", paginated: true, limit: 100 } }).then(dict, none),
    api.call("space-external", { body: { spaceId } }).then(dict, none),
  ]);
  const last = (all: Dict[], key: string): unknown => Math.max(...all.map((one) => known(one[key]) ?? 0)) || undefined;
  const programs = dicts(clients.clients);
  const alone = (id: unknown): boolean => programs.filter((one) => one.clientConfigId === id).length === 1;
  return [
    ...programs.map((one): Connection => ({ kind: "mcp", id: str(one.clientKey), handle: one.clientConfigId && alone(one.clientConfigId) ? short(str(one.clientConfigId)) : str(one.clientKey), name: str(one.displayName, "-"), people: dicts(one.connections).map((person) => str(person.userId)), since: last(dicts(one.connections), "connectedAt"), used: last(dicts(one.connections), "lastUsedAt"), state: "active" })),
    ...dicts(tokens.tokens).map((one): Connection => ({ kind: "token", id: str(one.botId), handle: short(str(one.botId)), name: str(one.name, "-"), people: [str(one.ownerUserId)], since: one.createdAt, used: one.lastUsedAt, state: `${str(one.status, "-")}${one.expiresAt ? ` until ${time(one.expiresAt).slice(0, 10)}` : ""}` })),
    ...recordsOf(bots.recordMap, "bot").filter((one) => strings(bots.botIds).includes(str(one.id))).map((one): Connection => ({ kind: "integration", id: str(one.id), handle: short(str(one.id)), name: str(one.name, "-"), people: [str(one.created_by_id)], since: one.created_time, used: undefined, state: str(one.type, "-") })),
    ...dicts(services.connections).map((one): Connection => ({ kind: "service", id: str(one.id), handle: short(str(one.id)), name: str(one.name, "-"), people: [str(one.created_by_id)], since: one.created_time, used: undefined, state: str(one.status, "-") })),
  ];
}

export const list: Command = {
  spec: { path: "workspace connections", summary: "What can reach the workspace: programs on the MCP server, personal access tokens, integrations, outside services", examples: [`${BIN} workspace connections`], screen: "list" },
  run: async () => {
    const [all, name] = await Promise.all([connections(), names()]);
    const rows = all.map((one) => ({ kind: one.kind, name: one.name, of: one.people.map(name).join(", ") || "-", since: time(one.since) || "-", last_used: time(one.used) || "-", state: one.state, id: one.handle }));
    return listView({ name: "connections", noun: "connection", view: view("connections of the workspace"), rows, total: rows.length, offset: 0, page: PAGE, open: `${BIN} workspace disconnect <id>`, emptyScope: "in this workspace", help: ["`mcp` a program on the MCP server, `token` a personal access token, `integration` a connection of the workspace, `service` an outside account", `This tool's own three ways in: \`${BIN} connect\``] });
  },
};

async function connection(text: string): Promise<Connection> {
  const all = await connections();
  const same = all.filter((one) => one.id === text || one.handle === short(text) || one.handle === text);
  const hits = same.length ? same : all.filter((one) => one.name.toLowerCase() === text.toLowerCase());
  if (hits.length === 1) return hits[0] as Connection;
  return usage(hits.length ? `${hits.length} connections are called '${text}'` : `there is no connection '${text}'`, (hits.length ? hits : all).map((one) => `${one.handle}  ${one.kind} ${one.name}`));
}
const there = (id: string) => async (): Promise<Record<string, string>> => ({ connection: (await connections()).some((one) => one.id === id) ? "there" : "gone" });

export const disconnect = defineWrite(api, {
  spec: { path: "workspace disconnect", summary: "Disconnect a program from the workspace, or delete a token or an integration", positionals: [{ name: "connection", desc: "Its id or name", required: true }], flags: [{ name: "of", type: "string", value: "<person>", desc: "Only the connection of this person (programs on the MCP server)" }], notes: ["This tool uses such connections too: `connect` shows which"], examples: [`${BIN} workspace disconnect <id>`, `${BIN} workspace disconnect <id> --of me`] },
  plan: async (parsed) => {
    const [one, { id: spaceId }] = await Promise.all([connection(parsed.positionals[0] as string), currentWorkspace()]);
    const of = flagString(parsed, "of");
    if (one.kind === "service") fail("NEEDS_BROWSER", `'${one.name}' is an outside account that Notion lets go of on its own page only`, [`Open ${PAGE}, Connections, the menu of '${one.name}', Disconnect`]);
    const person = of === undefined || one.kind !== "mcp" ? undefined : await userId(of);
    const step = one.kind === "mcp" ? { operation: "space-client-off", input: { body: { spaceId, clientKey: one.id, ...(person ? { userId: person } : {}) } } } : { operation: "space-bot-off", input: { body: { botId: one.id } } };
    const alone = !person || one.people.every((who) => who === person);
    return { target: `${one.kind} '${one.name}'`, effect: person ? `it no longer opens the workspace for ${of}` : "it no longer opens the workspace for anybody", ...step, done: "disconnected it", ...(alone ? { sets: { connection: "gone" } } : {}), first: { connection: "there" }, read: there(one.id), check: `${BIN} workspace connections` };
  },
});

export const tokenRename = defineWrite(api, {
  spec: { path: "workspace token-rename", summary: "Give a personal access token another name", positionals: [{ name: "token", desc: "Its id or name", required: true }, { name: "name", desc: "The new name", required: true }], examples: [`${BIN} workspace token-rename <id> "Backup script"`] },
  plan: async (parsed) => {
    const [text, name] = parsed.positionals as [string, string];
    const one = await connection(text);
    if (one.kind !== "token") usage(`'${one.name}' is no personal access token`);
    return { target: `token '${one.name}'`, effect: `it is called '${name}'`, operation: "space-token-name", input: { body: { botId: one.id, name } }, done: "renamed the token", sets: { name }, first: { name: one.name }, read: async () => ({ name: (await connections()).find((two) => two.id === one.id)?.name ?? "-" }), noop: (now) => (now.name === name ? "it has this name already" : undefined), check: `${BIN} workspace connections` };
  },
});

export const trusted: Command = {
  spec: { path: "workspace trusted", summary: "Email domains whose people may join the workspace by themselves", examples: [`${BIN} workspace trusted`], screen: "list" },
  run: async () => {
    const rows = (await domains()).map((one) => ({ domain: one.domain, joins: one.joins, id: short(one.id) }));
    return listView({ name: "domains", noun: "trusted domain", view: view("email domains that may join"), rows, total: rows.length, offset: 0, page: PAGE, open: `${BIN} workspace untrust <domain>`, emptyScope: "in this workspace", help: [`Add one: \`${BIN} workspace trust example.com\``] });
  },
};
async function domains(): Promise<Array<{ id: string; domain: string; joins: string }>> {
  const { id: spaceId } = await currentWorkspace();
  const answer = dict(await api.call("space-trusted", { body: { spaceId, clientVersion: "0" } }));
  return dicts(answer.results).map((one) => ({ id: str(one.id), domain: str(one.domain, str(one.domain_name)), joins: str(one.joinSpaceMethod, str(one.join_space_method, "click_to_join")).replace(/_/g, " ") }));
}
const trustedNow = (domain: string) => async (): Promise<Record<string, string>> => ({ [domain]: (await domains()).some((one) => one.domain === domain) ? "may join" : "may not join" });

export const trust = defineWrite(api, {
  spec: { path: "workspace trust", summary: "Let everybody with an address at this domain join the workspace", positionals: [{ name: "domain", desc: "Such as example.com", required: true }], flags: [{ name: "ask", type: "boolean", desc: "They ask first, and an owner lets them in" }, { name: "hidden", type: "boolean", desc: "The workspace is not suggested to them" }], examples: [`${BIN} workspace trust example.com --ask`] },
  plan: async (parsed) => {
    const domain = (parsed.positionals[0] as string).toLowerCase().replace(/^.*@/, "");
    const { id: spaceId } = await currentWorkspace();
    const read = trustedNow(domain);
    return { target: `domain ${domain}`, effect: parsed.flags.ask ? "its people may ask to join" : "its people may join by themselves", operation: "space-trust", input: { body: { spaceId, domain, joinSpaceMethod: parsed.flags.ask ? "request_to_join" : "click_to_join", disableWorkspaceDiscovery: parsed.flags.hidden === true } }, done: "added the domain", sets: { [domain]: "may join" }, read, check: `${BIN} workspace trusted` };
  },
});
export const untrust = defineWrite(api, {
  spec: { path: "workspace untrust", summary: "Stop letting an email domain join by itself", positionals: [{ name: "domain", desc: "Such as example.com", required: true }], examples: [`${BIN} workspace untrust example.com`] },
  plan: async (parsed) => {
    const all = await domains();
    const one = all.find((held) => held.domain === parsed.positionals[0] || short(held.id) === parsed.positionals[0]) ?? usage(`'${parsed.positionals[0]}' is not among the trusted domains`, all.map((held) => held.domain));
    return { target: `domain ${one.domain}`, effect: "its people no longer join by themselves; members stay", operation: "space-untrust", input: { body: { spaceId: (await currentWorkspace()).id, trustedDomainId: one.id } }, done: "removed the domain", sets: { [one.domain]: "may not join" }, first: { [one.domain]: "may join" }, read: trustedNow(one.domain), check: `${BIN} workspace trusted` };
  },
});

export const audit: Command = {
  spec: {
    path: "workspace audit",
    summary: "The audit log: who did what in the workspace (Enterprise plan)",
    flags: [
      { name: "since", type: "string", value: "<2026-12-01>", desc: "From this day on; 30 days back without it" },
      { name: "until", type: "string", value: "<2026-12-31>", desc: "Up to this day" },
      { name: "by", type: "string", value: "<person>", desc: "Only what this person did" },
      { name: "action", type: "string", value: "<name>", desc: "Only this kind of event, such as page.viewed" },
      { name: "oldest", type: "boolean", desc: "Oldest first" },
      { name: "limit", type: "int", default: 50, desc: "How many" },
      { name: "after", type: "string", value: "<cursor>", desc: "Below this cursor, as the output gives it" },
    ],
    examples: [`${BIN} workspace audit --since 2026-12-01 --by me`],
    screen: "list",
  },
  run: async (parsed) => {
    const { id: spaceId } = await currentWorkspace();
    const when = (flag: string, other: number): number => {
      const text = flagString(parsed, flag);
      const ms = text === undefined ? other : Date.parse(text);
      return Number.isNaN(ms) ? usage(`'${text}' is no day`, ["Give it as 2026-12-31"]) : ms;
    };
    const by = flagString(parsed, "by");
    const action = flagString(parsed, "action");
    const after = flagString(parsed, "after");
    const filters = { timeRange: { starting: when("since", Date.now() - 30 * 86_400_000), ending: when("until", Date.now()) }, ...(by === undefined ? {} : { actors: [{ type: "user", id: await userId(by) }] }), ...(action === undefined ? {} : { actions: [action] }) };
    const answer = await api.call("space-audit", { body: { spaceId, limit: flagInt(parsed, "limit") ?? 50, ...(after ? { cursor: after } : {}), filters, sort: parsed.flags.oldest ? "CreatedOldest" : "CreatedNewest" } }).then(dict, async (error: unknown) => {
      // Without the plan for it Notion refuses with the words of a session that has ended.
      if (isAxiError(error) && error.code === "AUTH_REQUIRED" && (await shared.call("me").catch(() => undefined))) return fail("FORBIDDEN", "Notion keeps the audit log for the Enterprise plan", [`See the plan: \`${BIN} workspace plan\``]);
      throw error;
    });
    const name = await names();
    const rows = dicts(answer.results).map((one) => ({ time: time(one.timestamp ?? one.createdTime) || str(one.timestamp, "-"), who: name(at(one, "actor.id") ?? one.actorId), action: str(one.actionName, str(one.type, "-")), on: str(at(one, "target.name"), str(at(one, "target.id"), "-")), from: str(one.ipAddress, "-") }));
    const again = [...(["since", "until", "by", "action"] as const).flatMap((flag) => (flagString(parsed, flag) === undefined ? [] : [`--${flag} ${JSON.stringify(flagString(parsed, flag))}`])), ...(parsed.flags.oldest ? ["--oldest"] : [])].join(" ");
    return cursorView({ name: "events", noun: "event", view: view("audit log", parsed.flags.oldest ? "oldest first" : "newest first"), rows, after, next: str(answer.nextCursor), page: PAGE, emptyScope: "in this time", moreCommand: `${BIN} workspace audit${again ? ` ${again}` : ""}` });
  },
};
