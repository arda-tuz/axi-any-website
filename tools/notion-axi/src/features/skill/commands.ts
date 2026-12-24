import { asOf, defineWrite, dict, dicts, flagBool, flagString, formatBytes, head, list as listOf, listView, moves, plural, str, truncate, usage, view, fullHint, type Command, type Dict, type Group, type Output, type State } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { plain, readRecord, readRecords, time, titleOf } from "../../records.ts";
import { contentOf, resolve, targetOf } from "../../target.ts";
import { callTool, toolAnswer } from "../../tools.ts";
import { currentWorkspace, workspaces } from "../../workspace.ts";
import { api } from "./api.ts";
import { frontmatter, pack, unpack } from "./archive.ts";

const BIN = "notion-axi";
const SKILL = { name: "skill", desc: "Id, link or exact title of the page of a skill", required: true } as const;
const SKILLS = { ...SKILL, variadic: true, desc: "Ids, links or exact titles" } as const;

/** What a setting is called here, in the tool that sets it, and in the record it is kept in. */
const SETTINGS = [
  { flag: "auto", tool: "use_automatically", desc: "Agents use it by themselves when it fits" },
  { flag: "connected", tool: "use_in_connected_agents", desc: "Agents connected over MCP may use it (it needs a description)" },
  { flag: "chat", tool: "show_in_chat", desc: "It stands in the menu of the chat" },
  { flag: "editor", tool: "show_in_editor", desc: "It stands in the menu of a selected text" },
  { flag: "during-meetings", tool: "show_during_meetings", desc: "It is offered during meeting notes" },
  { flag: "after-meetings", tool: "show_after_meetings", desc: "It is offered after meeting notes" },
] as const;

const word = (on: unknown): string => (on ? "on" : "off");

/** The account's own part of the workspace, where the settings of skills are kept, as it is now. */
async function prompts(): Promise<Dict> {
  const here = await currentWorkspace();
  const view = (await workspaces()).find((one) => one.id === here.id)?.view;
  return dict(dict((await readRecord("space_view", str(view?.id)))?.settings).ai_prompts);
}

function settingsOf(kept: Dict, id: string): State {
  const has = (key: string): boolean => listOf(kept[key]).includes(id);
  const enabled = has("installed_skill_page_ids");
  return {
    enabled: word(enabled),
    auto: word(enabled && dict(kept.automatic_use_disabled_by_skill)[id] !== true),
    connected: word(enabled && !listOf(dict(kept.disabled_agents_by_skill)[id]).includes("all_connected_agents")),
    chat: word(enabled && !has("hidden_from_chat_skill_page_ids")),
    editor: word(has("rich_text_skills")),
    "during-meetings": word(has("during_meeting_notes_skill_page_ids")),
    "after-meetings": word(has("after_meeting_notes_skill_page_ids")),
  };
}

/** The same settings, as the tool that changes them answers. */
const settingsSaid = (answer: Dict): State => {
  const said = dict(answer.settings);
  return { enabled: word(said.enabled), ...Object.fromEntries(SETTINGS.map((one) => [one.flag, word(said[one.tool])])) };
};

const list: Command = {
  spec: {
    path: "skill list",
    summary: "The skills you turned on, with their description and where they show",
    flags: [{ name: "connected", type: "boolean", desc: "Only those that agents connected over MCP may use, as they get them" }],
    examples: [`${BIN} skill`],
    screen: "list",
  },
  run: async (parsed) => {
    const connected = flagBool(parsed, "connected");
    let rows: Dict[];
    if (connected) {
      rows = [];
      for (let cursor: string | undefined = ""; cursor !== undefined; ) {
        const answer: Dict = await callTool("mcp-skills-enabled", cursor ? { start_cursor: cursor } : {});
        rows.push(...dicts(answer.skills).map((one) => ({ id: short(str(one.id)), name: str(one.name), description: str(one.description) })));
        cursor = str(answer.next_cursor) || undefined;
      }
    } else {
      const kept = await prompts();
      const ids = listOf(kept.installed_skill_page_ids).map((id) => str(id));
      const pages = ids.length ? await readRecords(ids.map((id) => ({ table: "block" as const, id }))) : [];
      rows = ids.flatMap((id, i) => {
        const page = pages[i];
        if (!page || page.alive === false) return [];
        const settings = settingsOf(kept, id);
        return [{ id: short(id), name: titleOf(page), description: truncate(plain(dict(page.properties).skill_description), 300).text, auto: settings.auto, connected: settings.connected, shows: SETTINGS.slice(2).filter((one) => settings[one.flag] === "on").map((one) => one.flag).join(" ") }];
      });
    }
    return listView({
      name: "skills",
      noun: "skill",
      view: view(connected ? "skills for connected agents" : "your skills", "as Notion lists them"),
      page: "https://app.notion.com",
      open: `${BIN} skill show <id>`,
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: connected ? "for connected agents" : "turned on",
      help: rows.length ? [] : [`Make one: \`${BIN} skill create "<name>" --description "<when to use it>" --file SKILL.md\``],
    });
  },
};

const show: Command = {
  spec: { path: "skill show", summary: "One skill: its instructions, files, settings and how often it was used", positionals: [SKILL], flags: [{ name: "full", type: "boolean", desc: "Whole instructions" }], examples: [`${BIN} skill show <skill>`], screen: "item" },
  run: async (parsed) => {
    const { id } = await targetOf(parsed, 0, "page");
    const { id: spaceId } = await currentWorkspace();
    const [skill, kept, used] = await Promise.all([callTool("mcp-skill-download", { id }), prompts(), api.call("skill-usage", { body: { spaceId, skillPageIds: [id] } })]);
    const { name, description, body } = frontmatter(str(skill.markdown));
    const usage = dicts(dict(used).results)[0] ?? {};
    const text = truncate(body.trim(), flagBool(parsed, "full") ? Infinity : 6000);
    const settings = settingsOf(kept, id);
    const files = dicts(skill.files).map((file) => str(file.path));
    return {
      ...head(view(`the skill '${name ?? ""}'`), { page: link(id) }),
      skill: { id: short(id), name: name ?? "", description: description ?? "", version: str(skill.version_id).slice(0, 12), used: plural(Number(usage.usageCount ?? 0), "time"), ...(Number(usage.lastUsedTime) ? { last_used: time(usage.lastUsedTime) } : {}) },
      settings,
      ...(files.length ? { files } : {}),
      instructions: text.text,
      ...moves([
        { action: "download it with its files", command: `${BIN} skill download ${short(id)} --out <folder>` },
        settings.enabled === "on" ? { action: "turn it off", command: `${BIN} skill disable ${short(id)}` } : { action: "turn it on", command: `${BIN} skill enable ${short(id)}` },
        { action: "replace it from a folder", command: `${BIN} skill upload <folder> --to ${short(id)}` },
      ]),
      ...(text.truncated ? { help: [fullHint(`${BIN} skill show ${short(id)} --full`, "instructions", text.total)] } : {}),
    } as Output;
  },
};

const madeId = (answer: unknown): string => str(dict(dicts(toolAnswer(answer).pages)[0]).id);

const create = defineWrite(api, {
  spec: {
    path: "skill create",
    summary: "Make a skill from Markdown; it is turned on for you at once",
    positionals: [{ name: "name", desc: "Its name; without it the one at the head of the file" }],
    flags: [
      { name: "description", short: "d", type: "string", value: "<words>", desc: "When an agent should use it; default the one at the head of the file" },
      { name: "file", type: "string", value: "<path|->", desc: "The instructions as Markdown, with or without a head of name and description; `-` reads stdin" },
      { name: "text", type: "string", value: "<markdown>", desc: "The instructions" },
      { name: "in", type: "string", value: "<page>", desc: "Below this page; default your private pages" },
    ],
    needs: ["file"],
    examples: [`${BIN} skill create "Weekly report" -d "Use it to write the weekly report" --file report.md`],
  },
  noDiff: "a new skill has no state before it: `notion-axi skill show <skill>` shows it",
  plan: async (parsed) => {
    const given = frontmatter((await contentOf(parsed)) ?? usage("a skill needs its instructions", ["Give --file <path> or --text <markdown>"]));
    const name = parsed.positionals[0] ?? given.name ?? usage("a skill needs a name: skill create <name>");
    const description = flagString(parsed, "description") ?? given.description ?? usage("a skill needs a description that says when to use it", ["--description \"Use it when ...\""]);
    const under = flagString(parsed, "in");
    const parent = under ? (await resolve(under, "page")).id : undefined;
    return {
      target: parent ? `a new page below ${link(parent)}` : "a new private page",
      effect: `make the skill '${name}': ${truncate(description, 200).text}`,
      steps: [
        { says: "make the page", operation: "mcp-skill-create", input: { body: { ...(parent ? { parent: { page_id: parent } } : {}), pages: [{ is_skill: true, properties: { title: name }, content: given.body }] } } },
        // The description is refused silently while the page is made.
        { says: "say when to use it", operation: "mcp-skill-describe", input: { body: { page_id: "(the id of the page)", command: "update_properties", properties: { skill_description: description } } }, from: (answers) => ({ body: { page_id: madeId(answers[0]), command: "update_properties", properties: { skill_description: description } } }) },
      ],
      after: (answer) => {
        const id = str(toolAnswer(answer).page_id);
        return id ? { skill: short(id), name, description, page: link(id) } : undefined;
      },
      whole: true,
      done: `made the skill '${name}'`,
      help: [`Where it shows: \`${BIN} skill set <skill> --editor on\``],
    };
  },
});

const convert = defineWrite(api, {
  spec: { path: "skill convert", summary: "Make a page a skill; its content stays", positionals: [{ ...SKILL, name: "page", desc: "Id, link or exact title of a page" }], flags: [{ name: "description", short: "d", type: "string", value: "<words>", desc: "When an agent should use it" }], examples: [`${BIN} skill convert <page> -d "Use it when ..."`] },
  plan: async (parsed) => {
    const { id } = await targetOf(parsed, 0, "page");
    const description = flagString(parsed, "description");
    const read = async (): Promise<State> => {
      const [kept, page] = await Promise.all([prompts(), readRecord("block", id)]);
      return { enabled: settingsOf(kept, id).enabled ?? "off", description: plain(dict(page?.properties).skill_description) };
    };
    return {
      target: link(id),
      effect: `make it a skill${description ? ` for: ${truncate(description, 200).text}` : ""}`,
      steps: [
        { says: "make it a skill", operation: "mcp-skill-convert", input: { body: { page_url: link(id) } } },
        ...(description ? [{ says: "say when to use it", operation: "mcp-skill-describe", input: { body: { page_id: id, command: "update_properties", properties: { skill_description: description } } } }] : []),
      ],
      sets: { enabled: "on", ...(description ? { description } : {}) },
      read,
      done: "the page is a skill",
      check: `${BIN} skill show ${short(id)}`,
    };
  },
});

const upload = defineWrite(api, {
  spec: {
    path: "skill upload",
    summary: "Bring a skill folder of this computer into Notion, as a new skill or over one that is there",
    positionals: [{ name: "path", desc: "A folder with a SKILL.md, a SKILL.md, or such a folder as .zip or .tar.gz", required: true }],
    flags: [
      { name: "to", type: "string", value: "<skill>", desc: "Replace the name, description, text and files of this skill" },
      { name: "in", type: "string", value: "<page>", desc: "A new one below this page; default your private pages" },
    ],
    examples: [`${BIN} skill upload ./weekly-report`, `${BIN} skill upload ./weekly-report --to <skill>`],
  },
  noDiff: "the archive is not compared with what is there: `notion-axi skill show <skill>` shows it",
  plan: async (parsed) => {
    const [to, under] = [flagString(parsed, "to"), flagString(parsed, "in")];
    if (to && under) usage("--to replaces a skill, --in makes a new one: give one of them");
    const { name, description, data } = await pack(parsed.positionals[0] as string);
    const target = to ? (await resolve(to, "page")).id : undefined;
    const parent = under ? (await resolve(under, "page")).id : undefined;
    const send = (id: string): { path: { id: string }; files: Record<string, { name: string; data: Uint8Array; type: string }> } => ({ path: { id }, files: { file: { name: "skill.tar.gz", data, type: "application/gzip" } } });
    return {
      target: target ? link(target) : parent ? `a new page below ${link(parent)}` : "a new private page",
      effect: `${target ? "replace it with" : "make"} the skill '${name}' (${formatBytes(data.length)} packed)`,
      steps: target
        ? [{ says: "send the folder", operation: "rest-skill-upload", input: send(target) }]
        : [
            { says: "make the page", operation: "mcp-skill-create", input: { body: { ...(parent ? { parent: { page_id: parent } } : {}), pages: [{ is_skill: true, properties: { title: name }, content: "" }] } } },
            { says: "send the folder", operation: "rest-skill-upload", input: send("(the id of the page)"), from: (answers) => send(madeId(answers[0])) },
          ],
      after: (answer) => {
        const said = dict(answer);
        return said.page_id ? { skill: short(str(said.page_id)), name, description, version: str(said.version_id).slice(0, 12), page: link(str(said.page_id)) } : undefined;
      },
      whole: true,
      done: target ? "replaced the skill" : `made the skill '${name}'`,
    };
  },
});

const download: Command = {
  spec: { path: "skill download", summary: "Save skills with their files to a folder, as every agent reads them", positionals: [SKILLS], flags: [{ name: "out", type: "string", value: "<folder>", desc: "Where to; each skill gets a folder of its own there; default the current folder" }], examples: [`${BIN} skill download <skill> --out ~/.claude/skills`], screen: { none: "it saves files" } },
  run: async (parsed) => {
    const out = flagString(parsed, "out") ?? ".";
    const files: string[] = [];
    for (const given of parsed.positionals) {
      const { id } = await resolve(given, "page");
      files.push(...(await unpack(str(dict(await api.call("rest-skill", { path: { id } })).url), out)));
    }
    return { as_of: asOf(), saved: `${plural(parsed.positionals.length, "skill")} with ${plural(files.length, "file")}`, files } as Output;
  },
};

const set = defineWrite(api, {
  spec: {
    path: "skill set",
    summary: "Say where a skill shows and who may use it",
    positionals: [SKILL],
    flags: SETTINGS.map((one) => ({ name: one.flag, type: "string" as const, value: "on|off", choices: ["on", "off"], desc: one.desc })),
    examples: [`${BIN} skill set <skill> --editor on --connected off`],
  },
  plan: async (parsed) => {
    const { id } = await targetOf(parsed, 0, "page");
    const wanted = SETTINGS.flatMap((one) => (flagString(parsed, one.flag) ? [{ ...one, on: flagString(parsed, one.flag) === "on" }] : []));
    if (!wanted.length) usage("say what to set", [SETTINGS.map((one) => `--${one.flag} on|off`).join(", ")]);
    return {
      target: `the skill ${link(id)}`,
      effect: wanted.map((one) => `${one.flag} ${word(one.on)}`).join(", "),
      operation: "mcp-skill-settings",
      input: { body: { skill_url: link(id), settings: Object.fromEntries(wanted.map((one) => [one.tool, one.on])) } },
      sets: Object.fromEntries(wanted.map((one) => [one.flag, word(one.on)])),
      after: (answer) => settingsSaid(toolAnswer(answer)),
      read: async () => settingsOf(await prompts(), id),
      done: "set the skill",
    };
  },
});

const turn = (on: boolean): Command =>
  defineWrite(api, {
    spec: { path: `skill ${on ? "enable" : "disable"}`, summary: on ? "Turn skills on for you" : "Turn skills off for you; their pages stay", positionals: [SKILLS], examples: [`${BIN} skill ${on ? "enable" : "disable"} <skill>`] },
    plan: async (parsed) => {
      const ids = await Promise.all(parsed.positionals.map(async (given) => (await resolve(given, "page")).id));
      const read = async (): Promise<State> => {
        const kept = await prompts();
        return Object.fromEntries(ids.map((id) => [short(id), settingsOf(kept, id).enabled ?? "off"]));
      };
      return {
        target: ids.map((id) => link(id)).join(", "),
        effect: on ? "turn on" : "turn off",
        steps: ids.map((id) => ({ says: `turn ${word(on)} ${short(id)}`, operation: "mcp-skill-settings", input: { body: { skill_url: link(id), settings: { enabled: on } } } })),
        sets: Object.fromEntries(ids.map((id) => [short(id), word(on)])),
        read,
        noop: (now) => (Object.values(now).every((one) => one === word(on)) ? `${word(on)} already` : undefined),
        done: `turned ${word(on)} ${plural(ids.length, "skill")}`,
      };
    },
  });

const del = defineWrite(api, {
  spec: { path: "skill delete", summary: "Move skills to the trash, for everybody who uses them", positionals: [SKILLS], examples: [`${BIN} skill delete <skill>`] },
  plan: async (parsed) => {
    const ids = await Promise.all(parsed.positionals.map(async (given) => (await resolve(given, "page")).id));
    return {
      target: ids.map((id) => link(id)).join(", "),
      effect: "move to the trash",
      steps: ids.map((id) => ({ says: `move ${short(id)} to the trash`, operation: "rest-page-update", input: { path: { id }, body: { in_trash: true } } })),
      sets: Object.fromEntries(ids.map((id) => [short(id), "in the trash"])),
      read: async () => Object.fromEntries((await readRecords(ids.map((id) => ({ table: "block" as const, id })))).map((page, i) => [short(ids[i] as string), page === undefined || page.alive === false ? "in the trash" : "there"])),
      done: `deleted ${plural(ids.length, "skill")}`,
    };
  },
});

const plugins: Command = {
  spec: { path: "skill plugins", summary: "Notion's plugins, which are sets of skills", examples: [`${BIN} skill plugins`], screen: "list" },
  run: async () => {
    const rows: Dict[] = [];
    for (let cursor: string | undefined = ""; cursor !== undefined; ) {
      const answer: Dict = dict(await api.call("rest-plugins", { query: { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) } }));
      rows.push(...dicts(answer.results).map((one) => ({ id: short(str(one.id)), name: str(one.name), description: str(one.description) })));
      cursor = str(answer.next_cursor) || undefined;
    }
    return listView({ name: "plugins", noun: "plugin", view: view("plugins of skills", "as Notion lists them"), page: "https://app.notion.com", open: `${BIN} skill plugin-download <id> --out <folder>`, rows, total: rows.length, offset: 0, emptyScope: "for this connection" });
  },
};

const pluginDownload: Command = {
  spec: { path: "skill plugin-download", summary: "Save a plugin with its skills to a folder", positionals: [{ name: "plugin", desc: "Its id, as `skill plugins` prints it", required: true }], flags: [{ name: "out", type: "string", value: "<folder>", desc: "Where to; default the current folder" }], examples: [`${BIN} skill plugin-download <plugin> --out ./plugins`], screen: { none: "it saves files" } },
  run: async (parsed) => {
    const given = parsed.positionals[0] as string;
    const { id } = parseRef(given) ?? usage(`'${given}' is not the id of a plugin`, [`Run \`${BIN} skill plugins\` for the ids`]);
    const files = await unpack(str(dict(await api.call("rest-plugin", { path: { id } })).url), flagString(parsed, "out") ?? ".");
    return { as_of: asOf(), saved: plural(files.length, "file"), files } as Output;
  },
};

const skill: Group = {
  name: "skill",
  summary: "Notion's skills (instructions agents follow): list, read, make, convert a page, upload or download a folder, turn on and off, delete",
  subcommands: { list, show, create, convert, upload, download, set, enable: turn(true), disable: turn(false), delete: del, plugins, "plugin-download": pluginDownload },
  fallback: "list",
};

export default skill;
