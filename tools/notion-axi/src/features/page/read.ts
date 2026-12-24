import { writeFile } from "node:fs/promises";
import { join, resolve as path } from "node:path";
import { at, dict, dicts, download, fail, flagBool, flagInt, flagList, flagString, formatBytes, head, isAxiError, list, listView, moves, num, place, plural, preview, safeFilename, str, usage, view, cursorView, type Command, type Dict, type Output, type Parsed } from "axi-site-kit";
import { api as base } from "../../api.ts";
import { link, short, type Ref } from "../../ids.ts";
import { propertyTexts, richText, users, valueText } from "../../props.ts";
import { iconOf, inOrder, plain, record, recordsOf, time, titleOf } from "../../records.ts";
import { resolve, targetOf } from "../../target.ts";
import { site } from "../../site.ts";
import { callTool, section } from "../../tools.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { rememberTypes } from "../../types.ts";
import { shortFiles } from "./files.ts";
import { cutAt, headings, outline, sectionOf } from "./markdown.ts";
import { remember, several, titleKept } from "./names.ts";

export const BIN = "notion-axi";
export const PAGE = { name: "page", desc: "Its id, link or exact title", required: true } as const;
export const PAGES = { ...PAGE, desc: "Ids, links or exact titles", variadic: true } as const;

/** More than this is cut: about 7000 tokens, longer than nearly every page a person wrote. */
const CUT = 24_000;

/** The page's record with all that is above it. A page is read by the official API too; this adds its place and its look at no extra time. */
export async function chunk(id: string): Promise<Dict> {
  const body = { page: { id, spaceId: (await currentWorkspace()).id }, limit: 1, cursor: { stack: [] }, verticalColumns: false };
  return dict(dict(await api.call("page-chunk", { body })).recordMap);
}

/** `deneme / Projects / Plan`: what stands above it, from the top. */
export function placeOf(map: Dict, id: string): string {
  const names: string[] = [];
  let one = record(map, "block", id) ?? record(map, "collection", id);
  for (let i = 0; one && i < 50; i++) {
    const [table, parent] = [str(one.parent_table), str(one.parent_id)];
    if (table === "space") {
      names.unshift("top level");
      break;
    }
    const above = record(map, table, parent);
    if (!above) break;
    // A database with one source has its name only there.
    if (/^(page|collection_view_page)$/.test(str(above.type)) || table === "team" || table === "collection") {
      const name = titleOf(above);
      // A database and its only source have the same name: it is one place.
      if (name !== names[0] && (name !== "Untitled" || above.type === "page")) names.unshift(name);
    }
    one = above;
  }
  return names.join(" / ");
}

/** What differs from a page as it comes: nothing is said about the rest. */
export function lookOf(format: Dict): string {
  const seen = dict(format.page_section_visibility);
  return [
    format.block_locked ? "locked" : "",
    format.page_font && format.page_font !== "default" ? `${str(format.page_font)} font` : "",
    format.page_small_text ? "small text" : "",
    format.page_full_width ? "full width" : "",
    at(format, "page_floating_table_of_contents.state") === "off" ? "no table of contents" : "",
    seen.comments === "section_hide" ? "discussions hidden" : seen.comments === "section_collapsed" ? "discussions collapsed" : "",
    seen.margin_comments === "minimal" ? "inline comments minimal" : "",
  ].filter(Boolean).join(", ");
}

function schemaTexts(schema: unknown): Record<string, string> {
  return Object.fromEntries(Object.values(dict(schema)).map(dict).map((one) => {
    const options = dicts(one.options).map((option) => str(option.value));
    return [str(one.name), `${str(one.type)}${options.length ? `: ${options.slice(0, 25).join(", ")}${options.length > 25 ? `, and ${options.length - 25} more` : ""}` : ""}`];
  }));
}

/** A wiki is a database whose home is a page: only the MCP server reads the content of that page. */
export const WIKI = "notion://wiki_block";

/** A link to a database is as good as one to a page: what it is, its properties and views, and the command that reads the rows. */
async function database(map: Dict, id: string, block: Dict): Promise<Output> {
  const wiki = at(block, "format.app_config_uri") === WIKI;
  const ids = [...new Set([str(block.collection_id), str(at(block, "format.collection_pointer.id")), ...dicts(at(block, "format.collection_pointers")).map((one) => str(one.id)), ...recordsOf(map, "collection_view").map((one) => str(at(one, "format.collection_pointer.id")))])].filter(Boolean);
  const sources = inOrder(map, "collection", ids).filter((one) => one.parent_id === id || ids.includes(str(one.id)));
  const title = sources[0] ? titleOf(sources[0]) : titleOf(block);
  remember([{ id, title }]);
  return {
    ...head(view(`${wiki ? "wiki" : "database"} '${title}'`), { page: link(id) }),
    in: placeOf(map, id),
    ...(block.alive === false ? { state: "in the trash" } : {}),
    sources: sources.map((one) => ({ id: short(str(one.id)), name: titleOf(one), ...(plain(one.description) ? { description: plain(one.description) } : {}), properties: schemaTexts(one.schema) })),
    views: inOrder(map, "collection_view", block.view_ids).map((one) => ({ id: short(str(one.id)), name: str(one.name, "(no name)"), type: str(one.type) })),
    ...(wiki ? { content: section(str((await callTool("mcp-fetch", { id })).text), "wiki-home-content") || "(the home of the wiki is empty)" } : {}),
    ...moves([...(wiki ? [{ action: "change the content", command: `${BIN} page edit ${short(id)} --wiki --text "<markdown>"` }] : []), { action: "read its rows", command: `${BIN} db query ${short(id)}` }, { action: "add a row", command: `${BIN} page create "<title>" --in ${short(id)} --set "<property>=<value>"` }]),
  };
}

/** The values the page's own answer cuts at 25: people, relations, mentions in a text. */
async function whole(id: string, properties: Dict): Promise<Dict> {
  const cut = Object.entries(properties).filter(([, one]) => dict(one).has_more === true || ["relation", "people", "rich_text", "title"].some((type) => list(dict(one)[type]).length >= 25));
  const full = await Promise.all(cut.map(async ([name, one]) => {
    const type = str(dict(one).type);
    const values: unknown[] = [];
    let start_cursor: string | undefined;
    do {
      const part = dict(await api.call("rest-page-property", { path: { id, property: decodeURIComponent(str(dict(one).id)) }, query: { page_size: 100, ...(start_cursor ? { start_cursor } : {}) } }));
      values.push(...dicts(part.results).map((item) => item[type]));
      start_cursor = part.has_more ? str(part.next_cursor) : undefined;
    } while (start_cursor);
    return [name, { type, [type]: values }] as const;
  }));
  return { ...properties, ...Object.fromEntries(full) };
}

/** Notion stops writing out a very long page and names the blocks it left; each can be asked for by its id. */
async function rest(ids: string[]): Promise<string> {
  const parts = await api.map(ids, async (id) => str(dict(await api.call("rest-page-markdown", { path: { id } })).markdown));
  return parts.filter(Boolean).join("\n\n");
}

async function one(ref: Ref & { title?: string }, parsed: Parsed, alone: boolean): Promise<Output> {
  const { id } = ref;
  const flag = (name: string): boolean => flagBool(parsed, name);
  const wantsText = !flag("props");
  const comments = flag("comments");
  const settle = <T>(asked: Promise<T>): Promise<T | Error> => asked.catch((error: unknown) => (isAxiError(error) && !/AUTH|RATE|NETWORK/.test(error.code) ? error : Promise.reject(error)));
  const nothing = Promise.resolve(undefined);
  const [text, page, map, talk] = await Promise.all([
    wantsText ? settle(api.call("rest-page-markdown", { path: { id }, ...(flag("transcript") ? { query: { include_transcript: true } } : {}) }).then(dict)) : nothing,
    settle(base.call("rest-page", { path: { id } }).then(dict)),
    settle(chunk(id)),
    comments ? settle(callTool("mcp-fetch", { id, include_discussions: true })) : nothing,
  ]);
  // Right after a move the page's records can still name the old place, while the official API has the new one.
  const above = page instanceof Error ? undefined : dict(page.parent);
  const elsewhere = (held: Dict): boolean => typeof above?.[str(above.type)] === "string" && above[str(above.type)] !== record(held, "block", id)?.parent_id;
  let records = map instanceof Error ? {} : map;
  for (let i = 0; i < 4 && record(records, "block", id) && elsewhere(records); i++) {
    await new Promise((done) => setTimeout(done, 400));
    records = await chunk(id).catch(() => records);
  }
  const block = record(records, "block", id);
  if (page instanceof Error) {
    if (block && /^collection_view/.test(str(block.type))) return database(records, id, block);
    if (ref.scheme === "collection" || /not_found/.test(page.message)) {
      const source = dict(await base.call("rest-data-source", { path: { id } }).catch(() => Promise.reject(page)));
      const title = richText(source.title) || "Untitled";
      return { ...head(view(`data source '${title}'`), { page: str(source.url, link(id)) }), id: short(id), properties: Object.fromEntries(Object.entries(dict(source.properties)).map(([name, one]) => [name, str(dict(one).type)])), ...moves([{ action: "read its rows", command: `${BIN} db query ${short(id)}` }]) };
    }
    if (!text || text instanceof Error || !block) throw page;
    return { ...head(view(`${str(block.type, "a")} block`), { page: link(id) }), in: placeOf(records, id), content: shortFiles(str(text.markdown)), ...moves([{ action: "change it", command: `${BIN} block set ${short(id)} --text "<markdown>"` }]) };
  }
  if (text instanceof Error) throw text;
  rememberTypes([page]);
  const properties = flag("full") || flag("props") ? await whole(id, dict(page.properties)) : dict(page.properties);
  const shown = propertyTexts(properties, flag("props"));
  const titleName = Object.keys(properties).find((name) => dict(properties[name]).type === "title");
  const title = (titleName && valueText(properties[titleName])) || "Untitled";
  remember([{ id, title }]);
  if (titleName) delete shown[titleName];
  const left = text ? list(text.unknown_block_ids).map((one) => str(one)) : [];
  const more = left.length && (flag("full") || flagString(parsed, "out")) ? await rest(left) : "";
  const gone = page.in_trash === true && wantsText && !str(text?.markdown);
  const read = gone ? await (await import("./trashed.ts")).trashedText(id).catch(() => undefined) : text ? [str(text.markdown), more].filter(Boolean).join("\n\n") : "";
  const markdown = read ?? "";
  const wanted = flagString(parsed, "section");
  const part = wanted ? sectionOf(markdown, wanted) : undefined;
  // A file on this computer keeps the addresses: whoever reads it may want the pictures, and has an hour for it.
  const content = flagString(parsed, "out") ? (part?.text ?? markdown) : shortFiles(part?.text ?? markdown);
  const icon = dict(page.icon);
  const iconText = str(icon.emoji) || (icon.type === "custom_emoji" ? `:${str(at(icon, "custom_emoji.name"))}:` : icon.type === "icon" ? `${str(at(icon, "icon.name"))}:${str(at(icon, "icon.color"))}` : icon.type ? iconOf(block) || str(icon.type) : "");
  const state = [page.in_trash ? "in the trash" : "", page.is_archived ? "archived" : "", block?.is_template ? "a template" : "", lookOf(dict(block?.format))].filter(Boolean).join(", ") || (page.is_locked ? "locked" : "");
  const cover = dict(page.cover);
  const out: Output = {
    ...head(view(`page '${title}'`), { page: link(id) }),
    in: placeOf(records, id),
    ...(iconText ? { icon: iconText } : {}),
    ...(cover.type && flag("props") ? { cover: str(at(cover, `${str(cover.type)}.url`)).split("?")[0] } : {}),
    ...(state ? { state } : {}),
    edited: time(Date.parse(str(page.last_edited_time))),
    ...(flag("props") ? { created: time(Date.parse(str(page.created_time))) } : {}),
    ...(page.public_url ? { public: str(page.public_url) } : {}),
    ...(Object.keys(shown).length ? { properties: shown } : {}),
  };
  if (map instanceof Error) out.in = `not read: ${map.message}`;
  const lines = `${BIN} page get ${short(id)}`;
  if (wantsText) {
    const file = flagString(parsed, "out");
    if (file) {
      const to = path(file);
      await writeFile(to, content).catch(() => fail("IO_ERROR", `could not write ${to}`));
      Object.assign(out, { saved: to, characters: content.length });
    } else if (flag("outline")) {
      const all = outline(markdown);
      out.outline = all.length ? all.join("\n") : "no headings";
      out.characters = markdown.length;
    } else {
      const cut = flag("full") ? content : cutAt(content, CUT);
      out.content = content ? cut : read === undefined ? "(not read: Notion gives the content of this page only after it is restored)" : "(the page is empty)";
      if (part && part.found > 1) out.sections = `${part.found} headings match '${wanted}': all of them are here`;
      if (cut.length < content.length) {
        out.shown = `the first ${cut.length} of ${content.length} characters: \`${lines} --full\` for all`;
        const rest_ = headings(content).filter((one) => content.split("\n").slice(0, one.from).join("\n").length >= cut.length);
        if (rest_.length) out.below = `${rest_.slice(0, 40).map((one) => preview(one.text, 60)).join(" | ")} (\`--section "<heading>"\` reads one)`;
      }
    }
    if (gone && content) out.not_as_usual = "in the trash its content comes from the page's blocks: links and layout can be missing until it is restored";
    if (left.length && !more) out.not_here = `Notion left out ${plural(left.length, "part")} of this long page: \`${lines} --full\` reads them too`;
  }
  if (talk !== undefined) {
    const said = talk instanceof Error ? undefined : str(talk.text);
    out.comments = said === undefined ? `not read: ${(talk as Error).message}` : section(said, "page-discussions") || (/discussion-urls?=/.test(said) ? [...said.matchAll(/discussion-urls?="([^"]*)"/g)].map((hit) => hit[1]).join(" ") : "none");
  }
  if (!alone) return out;
  return {
    ...out,
    ...place(site, short(id)),
    ...moves(
      page.in_trash
        ? [{ action: "restore", command: `${BIN} page restore ${short(id)}` }]
        : [
            { action: "change words", command: `${BIN} page edit ${short(id)} --replace "<old>" --with "<new>"` },
            { action: "add at the end", command: `${BIN} page edit ${short(id)} --append "<markdown>"` },
            ...(Object.keys(properties).length > 1 ? [{ action: "set a property", command: `${BIN} page set ${short(id)} "<property>=<value>"` }] : []),
          ],
    ),
  };
}

export const get: Command = {
  spec: {
    path: "page get",
    summary: "Read pages: place, properties and the whole content as Notion's markdown; a database gives its properties and views",
    positionals: [PAGES],
    flags: [
      { name: "section", type: "string", value: "<heading>", desc: "Only the part below this heading" },
      { name: "outline", type: "boolean", desc: "Only the headings" },
      { name: "props", type: "boolean", desc: "Only the properties, the empty ones and long relations included; no content" },
      { name: "full", type: "boolean", desc: `Everything, however long (else the first ${CUT} characters)` },
      { name: "comments", type: "boolean", desc: "The open discussions too" },
      { name: "transcript", type: "boolean", desc: "The transcripts of meeting notes too" },
      { name: "out", type: "string", value: "<file>", desc: "Write the markdown to a file" },
    ],
    examples: [`${BIN} page <link>`, `${BIN} page get "Weekly plan" --section "Next steps"`],
    screen: "item",
  },
  run: async (parsed) => {
    const given = parsed.positionals;
    if (given.length === 1) return one(await targetOf(parsed), parsed, true);
    if (flagString(parsed, "out")) usage("--out writes one page", [`\`${BIN} page export <page...>\` makes files of several`]);
    const pages = await api.map(given, async (text) => {
      try {
        return await one(await resolve(text), parsed, false);
      } catch (error) {
        if (!isAxiError(error) || /AUTH|RATE|NETWORK/.test(error.code)) throw error;
        return { page: text, not_read: error.message };
      }
    });
    if (pages.every((page) => "not_read" in page)) fail("NOT_FOUND", `none of the ${pages.length} pages could be read`, pages.map((page) => `${page.page}: ${page.not_read}`));
    return { ...head(view(plural(pages.length, "page")), { page: "https://app.notion.com" }), pages, ...moves([{ action: "change words in one", command: `${BIN} page edit <page> --replace "<old>" --with "<new>"` }]) };
  },
};

const KINDS = ["page_mention", "link_to_page", "property_mention", "comment_mention"] as const;

export const links: Command = {
  spec: {
    path: "page links",
    summary: "What links to a page: mentions in texts, link blocks, properties and comments",
    positionals: [PAGE],
    flags: [
      { name: "type", type: "list", choices: KINDS, value: "<types>", desc: "Only these kinds" },
      { name: "limit", type: "int", default: 25, value: "<n>", desc: "How many, 100 at most" },
      { name: "after", type: "string", value: "<cursor>", desc: "Go on below an earlier list" },
    ],
    examples: [`${BIN} page links <page>`, `${BIN} page links <page> --type page_mention,link_to_page`],
    screen: "list",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const types = flagList(parsed, "type");
    const after = flagString(parsed, "after");
    const answer = await callTool("mcp-list-page-backlinks", { page_id: id, page_size: Math.min(100, flagInt(parsed, "limit") ?? 25), ...(types.length ? { types } : {}), ...(after ? { cursor: after } : {}) });
    const rows = dicts(answer.backlinks).map(({ type, source, block_id }) => {
      const from = dict(source);
      return { id: short(str(from.id)), title: str(from.title, "Untitled"), type: str(type), edited: time(Date.parse(str(from.last_edited_time))), ...(block_id ? { block: short(str(block_id)) } : {}) };
    });
    return cursorView({
      name: "links",
      noun: "link",
      view: view(`what links to ${titleKept(id) ? `'${titleKept(id)}'` : "this page"}`),
      rows,
      after,
      next: str(answer.next_cursor) || undefined,
      page: link(id),
      open: `${BIN} page get <id>`,
      emptyScope: types.length ? `of the kind ${types.join(", ")}` : "to this page",
      moreCommand: `${BIN} page links ${short(id)}${types.length ? ` --type ${types.join(",")}` : ""}`,
    });
  },
};

const SPANS = { "7": 7, "28": 28, "90": 90, "365": 365, all: undefined } as const;

export const analytics: Command = {
  spec: {
    path: "page analytics",
    summary: "Views of a page by day, and who opened it",
    positionals: [PAGE],
    flags: [{ name: "days", type: "string", choices: Object.keys(SPANS), default: "28", value: "<days>", desc: "How far back" }],
    examples: [`${BIN} page analytics <page>`, `${BIN} page analytics <page> --days all`],
    screen: "item",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const spaceId = (await currentWorkspace()).id;
    const days = SPANS[flagString(parsed, "days") as keyof typeof SPANS];
    const [views, seen] = await Promise.all([api.call("page-analytics", { body: { pageId: id, spaceId, ...(days ? { days } : {}) } }), api.call("page-visitors", { body: { block: { id, spaceId }, limit: 32, includeTotalCount: true } }).then(dict)]);
    const rows = (Array.isArray(views) ? views : list(dict(views).results)).map(dict).filter((one) => num(one.total_views));
    const people = dicts(seen.pageVisits).length ? await users() : [];
    const visits = dicts(seen.pageVisits).map((visit) => {
      const user = str(visit.user_id);
      return { who: people.find((one) => one.id === user)?.name ?? short(user), visits: num(visit.total_visits) ?? "", last: time(visit.visited_at) };
    });
    const sum = rows.reduce((total, one) => total + (num(one.total_views) ?? 0), 0);
    return {
      ...head(view(`views of ${titleKept(id) ? `'${titleKept(id)}'` : "a page"}`, days ? `the last ${days} days` : "since it was made"), { page: link(id) }),
      views: sum,
      by_day: rows.length ? rows.map((one) => ({ day: str(one.ds).slice(0, 10), views: num(one.total_views), people: num(one.unique_views) })) : "0 views in this time",
      visitors: visits.length ? visits : "nobody is named",
      ...(num(seen.totalCount) === undefined ? {} : { visitors_in_all: num(seen.totalCount) }),
      ...moves([{ action: "read it", command: `${BIN} page get ${short(id)}` }]),
    };
  },
};

const FORMATS = ["markdown", "html", "pdf"] as const;

/** Notion makes the file in the background; its record says how far it is, and in the end where the file lies. */
async function taskOutput(key: string, spaceId: string, waitMs: number): Promise<Dict> {
  const until = Date.now() + waitMs;
  for (let pause = 400; ; pause = Math.min(pause * 1.5, 4000)) {
    const answer = dict(await api.call("task-output", { body: { requests: [{ pointer: { table: "task_output", id: key, spaceId }, version: -1 }] } }));
    const task = record(answer.recordMap, "task_output", key) ?? {};
    const value = dict(task.value);
    // A task can end well and still say that what it was for failed.
    if (task.lifecycle === "failure" || value.type === "error" || value.status === "failure") fail("NOTION_ERROR", `Notion could not finish it: ${str(at(value, "error.message"), str(value.message, str(value.error, "it gave no reason")))}`);
    if (task.lifecycle === "success" || value.type === "complete" || value.status === "success") return value;
    if (Date.now() + pause > until) fail("NETWORK_ERROR", `it is not finished after ${Math.round(waitMs / 1000)} s (${num(value.exportedCount) ?? 0} pages so far)`, ["A finished export also comes as a notification with its link: `notion-axi inbox`", "Give it longer with `--wait <seconds>`"]);
    await new Promise((done) => setTimeout(done, pause));
  }
}

export const export_: Command = {
  spec: {
    path: "page export",
    summary: "Save a page or a whole database as files: markdown, HTML or PDF, with the pages below it if wanted",
    positionals: [{ ...PAGES, desc: "Pages or databases: ids, links or exact titles" }],
    flags: [
      { name: "format", type: "string", choices: FORMATS, default: "markdown", value: "<format>", desc: "What the files are" },
      { name: "recursive", type: "boolean", desc: "The pages below it too" },
      { name: "comments", type: "boolean", desc: "The comments too (HTML only)" },
      { name: "all-rows", type: "boolean", desc: "Databases with all their rows and properties, not as their current view shows them" },
      { name: "no-files", type: "boolean", desc: "Leave out pictures and files" },
      { name: "flat", type: "boolean", desc: "No folders for the pages below" },
      { name: "paper", type: "string", choices: ["A4", "A3", "Letter", "Legal", "Tabloid"], default: "A4", value: "<size>", desc: "Paper of a PDF" },
      { name: "scale", type: "int", default: 100, value: "<percent>", desc: "Size of a PDF's content" },
      { name: "out", type: "string", value: "<folder>", desc: "Where the file goes (default: this folder)" },
      { name: "wait", type: "int", default: 300, value: "<seconds>", desc: "How long to wait for Notion to make it" },
    ],
    examples: [`${BIN} page export <page> --format pdf`, `${BIN} page export <page> --recursive --out ~/backup`],
    notes: ["Notion packs the files into a zip", "For the text of one page `page get --out <file>` is quicker"],
    screen: { none: "it saves a file" },
  },
  run: async (parsed) => {
    const spaceId = (await currentWorkspace()).id;
    const type = flagString(parsed, "format") as (typeof FORMATS)[number];
    const folder = path(flagString(parsed, "out") ?? ".");
    const targets = await several(parsed.positionals);
    const files = await api.map(targets, async ({ id, title }) => {
      const started = dict(
        await api.call("export-start", {
          body: {
            block: { id, spaceId },
            recursive: flagBool(parsed, "recursive"),
            shouldExportComments: flagBool(parsed, "comments"),
            exportOptions: {
              exportType: type,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              locale: "en",
              collectionViewExportType: flagBool(parsed, "all-rows") ? "all" : "currentView",
              includeContents: flagBool(parsed, "no-files") ? "no_files" : "everything",
              flattenExportFiletree: flagBool(parsed, "flat"),
              preferredViewMap: {},
              ...(type === "pdf" ? { pdfFormat: flagString(parsed, "paper"), scale: (flagInt(parsed, "scale") ?? 100) / 100 } : {}),
            },
          },
        }),
      );
      const value = await taskOutput(str(started.outputKey), str(started.spaceId, spaceId), (flagInt(parsed, "wait") ?? 300) * 1000);
      const url = str(value.exportURL);
      if (!url) fail("NOTION_ERROR", "the export is finished, but Notion gave no address for it");
      const end = /\.(\w{2,5})$/.exec(new URL(url).pathname)?.[1] ?? "zip";
      const saved = await download(api.client(), url, join(folder, `${safeFilename(title ?? titleKept(id) ?? "", "page")} ${short(id).slice(-6)} ${type}.${end}`), { overwrite: true });
      return { id: short(id), file: saved.path, size: formatBytes(saved.bytes), pages: num(value.pagesExported) ?? "" };
    });
    return { result: `saved ${plural(files.length, "export")} as ${type}`, files, ...(files.some((one) => one.file.endsWith(".zip")) ? { help: ["`unzip -o <file> -d <folder>` opens it"] } : {}) };
  },
};

export const task: Command = {
  spec: {
    path: "page task",
    summary: "How far a change is that Notion makes in the background (a write says so when it left one)",
    positionals: [{ name: "task", desc: "The id the write printed", required: true }],
    examples: [`${BIN} page task <id>`],
    screen: { none: "it asks for one state" },
  },
  run: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const answer = dict(await api.call("rest-async-task", { path: { id } }).catch((error: unknown) => (isAxiError(error) && !/AUTH|RATE|NETWORK/.test(error.code) ? callTool("mcp-get-async-task", { task_id: id }) : Promise.reject(error))));
    const said = dict(answer.async_task && typeof answer.async_task === "object" ? answer.async_task : answer);
    const { status, result, error } = said;
    // The task of a new page carries the whole page object; its address is enough.
    const made = dict(result);
    return { task: str(said.id, id), status: str(status, "unknown"), ...(result ? { result: made.url ? { id: short(str(made.id)), url: made.url } : result } : {}), ...(error ? { error } : {}) };
  },
};

/** Notion takes two letters here; it asks for the language of the page too. */
export function languageOf(text: string): string {
  if (/^[a-z]{2}(-[A-Z]{2})?$/.test(text)) return text === "zh-CN" ? "zh" : text;
  const names = new Intl.DisplayNames(["en"], { type: "language" });
  const codes = ["ar", "bg", "bn", "cs", "da", "de", "el", "en", "es", "fa", "fi", "fr", "he", "hi", "hu", "id", "it", "ja", "ko", "ms", "nl", "no", "pl", "pt", "ro", "ru", "sv", "ta", "th", "tr", "uk", "vi", "zh"];
  return codes.find((code) => names.of(code)?.toLowerCase() === text.toLowerCase()) ?? usage(`'${text}' is no language Notion translates into`, [`They are: ${codes.map((code) => `${names.of(code)} (${code})`).join(", ")}`]);
}

export const translate: Command = {
  spec: {
    path: "page translate",
    summary: "Read a page in another language (Notion AI); the page stays as it is",
    positionals: [PAGE],
    flags: [
      { name: "to", type: "string", value: "<language>", required: true, desc: "German, de, ..." },
      { name: "from", type: "string", value: "<language>", default: "English", desc: "What the page is written in" },
    ],
    examples: [`${BIN} page translate <page> --to German`, `${BIN} page translate <page> --from Turkish --to en`],
    notes: ["`page duplicate --language <language>` makes a translated copy"],
    screen: "item",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const [to, from] = [languageOf(flagString(parsed, "to") as string), languageOf(flagString(parsed, "from") as string)];
    const answer = dict(await api.call("translate-view", { body: { pagePointer: { table: "block", id, spaceId: (await currentWorkspace()).id }, targetLanguage: to, sourceLanguage: from } }));
    const texts = Object.entries(dict(answer.translatedBlockMap)).flatMap(([block, one]) => {
      const said = dict(one);
      const all = said.mapping === "properties" ? Object.values(dict(said.properties)).map((cell) => plain(dict(cell).value)) : [plain(said.value)];
      return all.some(Boolean) ? [{ id: short(block), text: all.filter(Boolean).join(" | ") }] : [];
    });
    return { ...head(view(`${titleKept(id) ? `'${titleKept(id)}'` : "a page"} in ${to}`, "block by block"), { page: link(id) }), blocks: texts.length ? texts : "nothing to translate", ...moves([{ action: "make a translated copy", command: `${BIN} page duplicate ${short(id)} --language ${to} --from-language ${from}` }]) };
  },
};
export { taskOutput };
