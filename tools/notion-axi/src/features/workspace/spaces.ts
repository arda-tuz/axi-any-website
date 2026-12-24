import { rmSync } from "node:fs";
import { cachePath, defineWrite, dict, flagBool, flagString, head, listView, moves, readSession, saveDefault, savedDefault, str, view, writeSession, type Command, type WriteStep } from "axi-site-kit";
import { readRecord, transaction } from "../../records.ts";
import { site } from "../../site.ts";
import { currentUser, currentWorkspace, workspaces } from "../../workspace.ts";
import { api } from "./api.ts";
import { connectedTo, nameConnections } from "./connections.ts";
import { asWords, changesOf, rowsOf, stateOf, wanted } from "./settings.ts";
import { BIN, PAGE, plan, publicData, short, sizes, spaceNamed } from "./space.ts";
import { SETTINGS } from "./space-settings.ts";

export const list: Command = {
  spec: { path: "workspace list", summary: "The workspaces of this account: plan, people, blocks, storage, and which one is in use", examples: [`${BIN} workspace`], screen: "list" },
  run: async () => {
    const [all, current] = await Promise.all([workspaces(), currentWorkspace()]);
    const rows = await Promise.all(
      all.map(async (one) => {
        const [open, size] = await Promise.all([publicData(one.id).catch(() => dict(undefined)), sizes(one.id).catch(() => ({ blocks: "-", storage: "-" }))]);
        const known = open.id ? open : one.space;
        return { id: short(one.id), name: one.name, in_use: one.id === current.id ? "yes" : "", you: str(open.membershipType, "-").replace(/_/g, " "), plan: plan(known), members: open.memberCount ?? "-", guests: open.guestCount ?? "-", blocks: size.blocks, storage: size.storage, address: str(open.domain, "-") };
      }),
    );
    return listView({ name: "workspaces", noun: "workspace", view: view("workspaces of this account"), rows, total: rows.length, offset: 0, page: PAGE, open: `${BIN} workspace use <name>`, emptyScope: "of this account", help: [`Settings: \`${BIN} workspace settings\`; plan and invoices: \`${BIN} workspace plan\``] });
  },
};

export const use: Command = {
  spec: { path: "workspace use", summary: "Choose the workspace all commands work in; it is remembered", positionals: [{ name: "workspace", desc: "Its name or id", required: true, variadic: true }], notes: ["The official API and the MCP server need a connection for each workspace; the output says which are missing"], examples: [`${BIN} workspace use "My team"`], screen: "item" },
  run: async (parsed) => {
    const [to, before] = await Promise.all([spaceNamed(parsed.positionals.join(" ")), Promise.resolve(savedDefault(site, "workspace"))]);
    if (before?.value !== to.id) {
      await nameConnections();
      saveDefault(site, "workspace", to.id, to.name);
      const session = readSession(site);
      if (session) {
        const { rest: _rest, mcp: _mcp, space: _space, ...tokens } = session.tokens;
        writeSession(site, { ...session, tokens });
      }
      // Kept answers, titles and trails are of the other workspace.
      rmSync(cachePath(site, ""), { recursive: true, force: true });
    }
    const missing = before?.value === to.id ? [] : (["rest", "mcp"] as const).filter((way) => !connectedTo(way, to.id));
    return {
      ...head(view(`workspace '${to.name}'`), { page: PAGE }),
      result: before?.value === to.id ? "in use already" : "in use from now on",
      id: short(to.id),
      ...(before && before.value !== to.id ? { before: before.label ?? short(before.value) } : {}),
      connections: missing.length ? `no connection of its own stored for: ${missing.map((way) => (way === "rest" ? "the official API" : "the MCP server")).join(", ")}` : "as they were",
      ...moves([...missing.map((way) => ({ action: way === "rest" ? "connect the official API" : "connect the MCP server", command: `${BIN} connect ${way}` })), { action: "see the connections", command: `${BIN} connect` }]),
    };
  },
};

export const settings: Command = {
  spec: { path: "workspace settings", summary: "Every setting of the workspace with its value now and the values it takes", positionals: [{ name: "words", desc: "Only settings about this", variadic: true }], examples: [`${BIN} workspace settings`, `${BIN} workspace settings guests`], screen: "list" },
  run: async (parsed) => {
    const space = await currentWorkspace();
    const record = await readRecord("space", space.id);
    const about = parsed.positionals.join(" ");
    const rows = rowsOf(SETTINGS, { space: record }, about);
    return listView({ name: "settings", noun: "setting", view: view(`settings of '${str(record?.name, space.name)}'`), rows, total: rows.length, offset: 0, page: PAGE, open: `${BIN} workspace set <setting>=<value>`, emptyScope: about ? `about '${about}'` : "", help: [`Email domains that may join: \`${BIN} workspace trusted\`; the address for sites: \`${BIN} share domains\``] });
  },
};

export const set = defineWrite(api, {
  spec: { path: "workspace set", summary: "Change settings of the workspace: name, icon, guests, publishing, export, AI, connections", positionals: [{ name: "setting=value", desc: "One or several, as `workspace settings` lists them", required: true, variadic: true }], notes: ["Some settings need a paid plan; Notion says so"], examples: [`${BIN} workspace set name="My team" icon=🌱`, `${BIN} workspace set guests=off export=off`] },
  plan: async (parsed) => {
    const asked = wanted(parsed.positionals, SETTINGS, `${BIN} workspace settings`);
    const space = await currentWorkspace();
    const read = async (): Promise<Record<string, string>> => stateOf(asked, { space: await readRecord("space", space.id) });
    const plain = asked.filter(({ setting }) => !setting.via);
    const steps: WriteStep[] = [];
    if (plain.length) steps.push({ says: `change ${plain.map(({ setting }) => setting.name).join(", ")}`, operation: "transact", input: { body: await transaction(changesOf(plain, () => space.id)) } });
    for (const one of asked) {
      const value = asWords([one])[one.setting.name] === "on";
      if (one.setting.via === "guests") steps.push({ says: `${value ? "allow" : "forbid"} guests`, operation: "space-guests", input: { body: { spaceId: space.id, newDisableGuestsValue: !value, keepExistingGuests: true } } });
      if (one.setting.via === "patch") steps.push({ says: `turn ${one.setting.name} ${value ? "on" : "off"}`, operation: "space-patch", input: { body: { spaceId: space.id, settingsPatch: { [one.setting.at.replace("settings.", "")]: value }, unsetSettingKeys: [] } } });
    }
    const sets = asWords(asked);
    return { target: `workspace '${space.name}'`, effect: Object.entries(sets).map(([name, value]) => `${name} becomes ${value}`).join("; "), steps, done: "changed the workspace", sets, first: await read(), read, noop: (now) => (Object.entries(sets).every(([name, value]) => now[name] === value) ? "it is so already" : undefined), check: `${BIN} workspace settings` };
  },
});

export const create = defineWrite(api, {
  spec: { path: "workspace create", summary: "Make a new workspace", positionals: [{ name: "name", desc: "Its name", required: true, variadic: true }], flags: [{ name: "icon", type: "string", value: "<emoji|address>", desc: "Its icon" }, { name: "for", type: "string", choices: ["personal", "team"], default: "personal", desc: "For yourself or for several people" }], examples: [`${BIN} workspace create Garden --icon 🌱`] },
  noDiff: "a new workspace has no state before it",
  plan: async (parsed) => {
    const name = parsed.positionals.join(" ");
    const planType = flagString(parsed, "for") ?? "personal";
    return { target: `workspace '${name}'`, effect: "a new workspace on the free plan, with you as its owner", operation: "space-create", input: { body: { name, icon: flagString(parsed, "icon") ?? "", planType, shouldCreateUserPersonaTeam: planType === "team", createSpaceView: true } }, done: "made the workspace", sets: { name }, whole: true, after: (answer) => ({ name, id: short(str(dict(answer).spaceId)) }), check: `${BIN} workspace`, help: [`Work in it: \`${BIN} workspace use "${name}"\``] };
  },
});

const gone = (id: string) => async (): Promise<Record<string, string>> => ({ workspace: (await workspaces()).some((one) => one.id === id) ? "there" : "gone" });

export const remove = defineWrite(api, {
  spec: { path: "workspace delete", summary: "Delete a workspace for good with everything in it", positionals: [{ name: "workspace", desc: "Its name or id", required: true, variadic: true }], examples: [`${BIN} workspace delete Garden`] },
  plan: async (parsed) => {
    const space = await spaceNamed(parsed.positionals.join(" "));
    const organization = str(space.space.organization_id);
    return { target: `workspace '${space.name}' ${short(space.id)}`, effect: "it is deleted for everybody, with all its pages", operation: "space-delete", input: { body: { spaceId: space.id, source: "user_initiated_deletion", ...(organization ? { organizationId: organization } : {}) } }, done: "deleted the workspace", sets: { workspace: "gone" }, first: { workspace: "there" }, read: gone(space.id), settle: true, check: `${BIN} workspace --fresh` };
  },
});

export const leave = defineWrite(api, {
  spec: { path: "workspace leave", summary: "Leave a workspace", positionals: [{ name: "workspace", desc: "Its name or id", required: true, variadic: true }], examples: [`${BIN} workspace leave Garden`] },
  plan: async (parsed) => {
    const [space, me] = await Promise.all([spaceNamed(parsed.positionals.join(" ")), currentUser()]);
    return { target: `workspace '${space.name}' ${short(space.id)}`, effect: "you lose access to everything in it, your private pages there too", operation: "space-leave", input: { body: { userIds: [me.id], spaceId: space.id, revokeUserTokens: false } }, done: "left the workspace", sets: { workspace: "gone" }, first: { workspace: "there" }, read: gone(space.id), check: `${BIN} workspace --fresh` };
  },
});

export const exportAll = defineWrite(api, {
  spec: {
    path: "workspace export",
    summary: "Have the whole workspace packed as a zip; Notion mails you the address",
    flags: [
      { name: "as", type: "string", choices: ["markdown", "html", "pdf"], default: "markdown", desc: "Markdown with CSV for databases, HTML, or PDF (paid plan)" },
      { name: "comments", type: "boolean", desc: "Comments too" },
      { name: "no-files", type: "boolean", desc: "Without pictures and files" },
      { name: "views", type: "string", choices: ["all", "current"], default: "all", desc: "All rows of a database, or those of its first view" },
    ],
    notes: ["One page with what is under it: `page export`"],
    examples: [`${BIN} workspace export`, `${BIN} workspace export --as html --comments`],
  },
  noDiff: "an export changes nothing: `workspace exports` shows how far it is",
  plan: async (parsed) => {
    const space = await currentWorkspace();
    const as = flagString(parsed, "as") ?? "markdown";
    return { target: `workspace '${space.name}'`, effect: `it is packed as ${as}, and Notion mails the address of the file`, operation: "space-export", input: { body: { spaceId: space.id, exportOptions: { exportType: as, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: "en", collectionViewExportType: flagString(parsed, "views") === "current" ? "currentView" : "all", includeContents: flagBool(parsed, "no-files") ? "no_files" : "everything" }, shouldExportComments: flagBool(parsed, "comments") } }, done: "started the export", sets: { export: "started" }, check: `${BIN} workspace exports` };
  },
});

export const exports: Command = {
  spec: { path: "workspace exports", summary: "Exports that are being made now, and how many pages they have done", examples: [`${BIN} workspace exports`], screen: "list" },
  run: async () => {
    const space = await currentWorkspace();
    const answer = await api.call("space-exports", { body: { spaceId: space.id } });
    const rows = (Array.isArray(answer) ? answer : []).map((one) => ({ pages: dict(one).exportedPageCount ?? "-", state: str(dict(one).status, "running") }));
    return listView({ name: "exports", noun: "export", view: view(`exports of '${space.name}' that are being made`), rows, total: rows.length, offset: 0, page: PAGE, emptyScope: "being made now", help: ["A finished export comes by email"] });
  },
};

