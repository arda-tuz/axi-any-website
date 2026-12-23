import { decodeEntities, dicts, download, fail, flagBool, flagInt, flagString, formatBytes, head, htmlText, list as items, moves, str, usage, view, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { resolve } from "node:path";
import { defineChange } from "../../change.ts";
import { BIN, HOME, pageOf, short, when, word } from "../../format.ts";
import { near } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { search } from "../../search.ts";
import { api } from "./api.ts";

const TEMPLATE = { name: "template", desc: "A template: `<name>/<code>` as the lists print it, or the address of its page", required: true };
/** `ieee-conference-template/grfzhhncsfqn`: the part of the address that names a template or an example. */
const nameIn = (address: string): string => /\/(?:latex\/(?:templates|examples)|articles)\/([^/?#]+\/[a-z]+)/.exec(address)?.[1] ?? address;
function parts(given = ""): { slug: string; code: string } {
  const [slug = "", code = ""] = nameIn(given.trim()).split("/");
  if (!slug || !/^[a-z]{6,}$/.test(code)) usage(`'${given}' names no template`, [`Search: \`${BIN} templates search "<words>"\``]);
  return { slug, code };
}
const OPEN = `${BIN} templates view <template>`;
const USE = `Make a project of one: \`${BIN} templates use <template>\``;
const COLUMNS = { key: "template", columns: ["title", "by", "about"] };

const TYPES: Record<string, string> = { template: "template", example: "example", article: "article" };
const find = defineRows(
  { path: "templates search", summary: "Search the gallery of templates: journals, theses, CVs, posters, slides", name: "templates", noun: "template", ...COLUMNS, more: ["tags", "official", "kind"], limit: 20, positionals: [{ name: "words", desc: "What to look for", required: true, variadic: true }], examples: [`${BIN} templates search ieee conference`], notes: ["The search gives its first 1000 at most"] },
  async (parsed, full) => {
    const words = parsed.positionals.join(" ");
    const from = flagInt(parsed, "offset") ?? 0;
    const all = flagBool(parsed, "all");
    const { hits, total } = await search("gallery-production", words, all ? 1000 : from + (flagInt(parsed, "limit") ?? 20), 0, ["title", "author", "description", "tags", "url", "type", "official"]);
    return { view: view(`the gallery, searched for '${words}'`, "best first"), rows: hits.map((one) => ({ template: nameIn(str(one.url)), title: decodeEntities(str(one.title)), by: short(decodeEntities(str(one.author)), full, 60), about: short(decodeEntities(str(one.description)), full, 120), tags: items(one.tags).map((tag) => str((tag as Dict).title)).join(", ") || "-", official: one.official ? "yes" : "no", kind: TYPES[str(one.type)] ?? str(one.type) })), total, page: `${HOME}/latex/templates`, tabs: `newest: \`${BIN} templates list\`, categories and tags: \`${BIN} templates tags\``, open: OPEN, command: `${BIN} templates search ${word(words)}`, emptyScope: `for '${words}'`, help: [USE] };
  },
);

const cards = (html: string): Dict[] =>
  html.split('<div class="gallery-thumbnail').slice(1).map((card) => {
    const pick = (from: RegExp): string => htmlText(from.exec(card)?.[1] ?? "").trim();
    return { template: nameIn(decodeEntities(/<a href="([^"]+)"/.exec(card)?.[1] ?? "")), title: pick(/class="caption-title">([\s\S]*?)<\/span>/), about: pick(/class="caption-description">([\s\S]*?)<\/p>/), by: pick(/class="author-name">([\s\S]*?)<\/div>/), official: /badge-content">Official/.test(card) ? "yes" : "no" };
  }).filter((one) => /\/[a-z]{6,}$/.test(one.template));
const lastPage = (html: string): number => Math.max(1, ...[...html.matchAll(/\/page\/(\d+)"/g)].map((match) => Number(match[1])));
async function unknownTag(tag: string): Promise<never> {
  const { hits } = await search("gallery-production", tag.replace(/-/g, " "), 100, 0, ["tags"]);
  fail("NOT_FOUND", `the gallery has nothing with the tag '${tag}'`, [...near(tag, [...new Set(hits.flatMap((one) => dicts(one.tags)).map((one) => str(one.name)))], "Tags of what the search finds"), `Tags with some words: \`${BIN} templates tags --search "<words>"\``]);
}
const recent = defineRows(
  { path: "templates list", summary: "The newest templates of the gallery, or those with a tag", name: "templates", noun: "template", ...COLUMNS, more: ["official"], limit: 30, flags: [{ name: "tag", type: "string", value: "<tag>", desc: "Only those with this tag, as `templates tags` prints it" }, { name: "page", type: "int", desc: "Page of the gallery", default: 1 }], examples: [`${BIN} templates list --tag ieee-official`] },
  async (parsed, full) => {
    const tag = flagString(parsed, "tag");
    const number = flagInt(parsed, "page") ?? 1;
    const html = String(await (tag ? api.call("gallery-tag", { path: { tag, number } }) : api.call("gallery-recent", { path: { number } })));
    // Above the list proper stand a few featured ones; the first page of the list repeats none of them.
    const rows = cards(html);
    if (tag && !rows.length) await unknownTag(tag);
    const last = Math.max(number, lastPage(html));
    const command = `${BIN} templates list${tag ? ` --tag ${tag}` : ""}`;
    return { view: view(tag ? `the gallery, tag ${tag}` : "the newest templates of the gallery", "newest first"), rows: rows.map((one) => ({ ...one, about: short(one.about, full, 120), by: short(one.by, full, 60) })), page: `${HOME}${tag ? `/gallery/tagged/${tag}` : "/latex/templates/recent"}/page/${number}`, tabs: `search: \`${BIN} templates search <words>\`, categories and tags: \`${BIN} templates tags\``, open: OPEN, command: `${command}${number > 1 ? ` --page ${number}` : ""}`, extra: { page_number: `${number} of ${last}` }, help: [...(number < last ? [`Next page: \`${command} --page ${number + 1}\``] : []), USE] };
  },
);
const tags = defineRows(
  { path: "templates tags", summary: "The categories of the gallery, the tags related to one, or the tags with some words", name: "tags", noun: "tag", key: "tag", columns: ["title", "templates"], limit: 100, positionals: [{ name: "tag", desc: "A category or tag: list what is related to it" }], flags: [{ name: "search", type: "string", value: "<words>", desc: "Tags with these words, and how many of the best 1000 templates found have them" }], examples: [`${BIN} templates tags`, `${BIN} templates tags --search ieee`, `${BIN} templates tags academic-journal`] },
  async (parsed) => {
    const [of] = parsed.positionals;
    const words = flagString(parsed, "search");
    const shared = { open: `${BIN} templates list --tag <tag>`, tabs: `newest: \`${BIN} templates list\`, search: \`${BIN} templates search <words>\`` };
    if (words) {
      if (of) usage("give a tag or --search, not both", [`${BIN} templates tags --search ${word(words)}`]);
      const { hits } = await search("gallery-production", words, 1000, 0, ["tags"]);
      const found = new Map<string, { tag: string; title: string; templates: number }>();
      for (const tag of hits.flatMap((one) => dicts(one.tags))) {
        const one = found.get(str(tag.name)) ?? { tag: str(tag.name), title: str(tag.title), templates: 0 };
        one.templates += 1;
        found.set(one.tag, one);
      }
      const rows = [...found.values()].filter((one) => words.toLowerCase().split(/\s+/).every((part) => `${one.tag} ${one.title}`.toLowerCase().includes(part))).sort((a, b) => b.templates - a.templates);
      return { ...shared, view: view(`the tags of the gallery with '${words}'`, "most used first"), rows, page: `${HOME}/latex/templates`, command: `${BIN} templates tags --search ${word(words)}`, emptyScope: `with '${words}'` };
    }
    const html = String(await (of ? api.call("gallery-tag", { path: { tag: of, number: 1 } }) : api.call("gallery-front")));
    const part = of ? html.slice(html.indexOf("<h2>Related Tags</h2>")) : html;
    if (of && !cards(html).length) await unknownTag(of);
    const found = new Map<string, Dict>();
    for (const [, tag, inside] of part.matchAll(/<a[^>]*href="\/(?:latex\/templates|gallery)\/tagged\/([^"/]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const title = htmlText((inside as string).replace(/<img[^>]*>/g, "")).trim().split("\n")[0] as string;
      if (tag && title && !found.has(tag)) found.set(tag, { tag: decodeURIComponent(tag), title });
    }
    return { ...shared, view: view(of ? `the tags related to ${of}` : "the categories of the gallery", "as the page lists them"), rows: [...found.values()], page: `${HOME}${of ? `/gallery/tagged/${of}` : "/latex/templates"}`, command: `${BIN} templates tags${of ? ` ${of}` : ""}`, help: of ? [] : [`Tags related to one: \`${BIN} templates tags <tag>\`, tags with some words: \`${BIN} templates tags --search <words>\``] };
  },
);

interface Item { title: string; details: Dict; tags: string[]; official: boolean; use: URLSearchParams | undefined; version: string; pdf: string; source: string }
async function load(given: string): Promise<Item & { name: string }> {
  const { slug, code } = parts(given);
  const html = String(await api.call("gallery-item", { path: { slug, code } }));
  const details: Dict = {};
  for (const [, name, inside] of html.matchAll(/<div class="template-detail"><div><b>([^<]*):<\/b><\/div><div[^>]*>([\s\S]*?)<\/div><\/div>/g)) details[(name as string).toLowerCase().replace(/ /g, "_")] = /data-timestamp-for-title="(\d+)"/.test(inside as string) ? when(Number(/data-timestamp-for-title="(\d+)"/.exec(inside as string)?.[1]) * 1000).slice(0, 10) : htmlText(inside as string).trim();
  const [, version = "", query] = /href="\/project\/new\/template\/(\d+)\?([^"]*)"/.exec(html) ?? [];
  return {
    name: `${slug}/${code}`,
    title: htmlText(/class="gallery-item-title"><h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").trim(),
    details,
    tags: [...html.matchAll(/href="\/gallery\/tagged\/([^"/]+)"><span class="badge /g)].map((match) => decodeURIComponent(match[1] as string)),
    official: /title="This template has been approved/.test(html),
    use: query ? new URLSearchParams(decodeEntities(query)) : undefined,
    version,
    pdf: decodeEntities(/href="([^"]+\.pdf)"[^>]*gallery-download-pdf/.exec(html)?.[1] ?? /href="([^"]+\.pdf)"/.exec(html)?.[1] ?? ""),
    source: decodeEntities(/id="modalViewSource"[\s\S]*?<(?:pre|code)[^>]*>(?:<code[^>]*>)?([\s\S]*?)<\/(?:pre|code)>/.exec(html)?.[1] ?? "").trim(),
  };
}
const read: Command = {
  spec: { path: "templates view", screen: "item", summary: "One template: what it is, author, licence, tags, its source", positionals: [TEMPLATE], flags: [{ name: "full", type: "boolean", desc: "All of its source" }], examples: [`${BIN} templates view ieee-conference-template/grfzhhncsfqn`] },
  run: async (parsed) => {
    const one = await load(parsed.positionals[0] as string);
    const full = flagBool(parsed, "full");
    const cut = !full && one.source.length > 1_500;
    return {
      ...head(view(`a template of the gallery`), { page: `${HOME}/latex/templates/${one.name}` }),
      template: { template: one.name, title: one.title, official: one.official ? "yes, approved by the publisher" : "no", ...one.details, tags: one.tags.join(", ") || "-", compiler: one.use?.get("latexEngine") || "-", main_file: one.use?.get("mainFile") || "-" },
      source: one.source ? `${cut ? one.source.slice(0, 1_500) : one.source}${cut ? `... (${one.source.length} characters, all with --full)` : ""}` : "-",
      ...moves([
        ...(one.use ? [{ action: "make a project of it", command: `${BIN} templates use ${one.name}` }] : []),
        ...(one.pdf ? [{ action: "save its PDF", command: `${BIN} templates pdf ${one.name}` }] : []),
        ...(one.tags[0] ? [{ action: "see others like it", command: `${BIN} templates list --tag ${one.tags[0]}` }] : []),
      ], one.use ? [] : ["make a project of it: the page offers none"]),
    } as Output;
  },
};
const pdf: Command = {
  spec: { path: "templates pdf", screen: { none: "it saves a file" }, summary: "Save the PDF that shows how a template looks", positionals: [TEMPLATE], flags: [{ name: "out", type: "string", value: "<file>", desc: "Where to save it (default: its name, here)" }], examples: [`${BIN} templates pdf ieee-conference-template/grfzhhncsfqn`] },
  run: async (parsed) => {
    const { slug, code } = parts(parsed.positionals[0]);
    const saved = await download(api.client(), `/latex/templates/${slug}/${code}.pdf`, resolve(flagString(parsed, "out") ?? `${slug}.pdf`), { overwrite: true });
    return { result: `saved the PDF of ${slug}/${code}`, file: saved.path, size: formatBytes(saved.bytes) };
  },
};
const use = defineChange(api, {
  noDiff: "a new project has no state before it: the output names it",
  spec: { path: "templates use", summary: "Make a project from a template", positionals: [TEMPLATE], flags: [{ name: "name", type: "string", value: "<name>", desc: "Name of the project (default: the template's title)" }], examples: [`${BIN} templates use ieee-conference-template/grfzhhncsfqn --name "My paper"`] },
  plan: async (parsed) => {
    const one = await load(parsed.positionals[0] as string);
    const from = one.use ?? fail("OVERLEAF_ERROR", `the page of ${one.name} offers no project`, near(one.name, []));
    const name = flagString(parsed, "name") ?? from.get("templateName") ?? one.title;
    const given = (key: string): string => from.get(key) ?? "";
    const body = { templateId: given("id"), templateVersionId: one.version, templateName: name, ...(given("latexEngine") ? { compiler: given("latexEngine") } : {}), ...(given("texImage") ? { imageName: given("texImage") } : {}), ...(given("mainFile") ? { mainFile: given("mainFile") } : {}), ...(given("brandVariationId") ? { brandVariationId: given("brandVariationId") } : {}) };
    return {
      target: "the projects of the account", effect: `make the project "${name}" from the template "${one.title}"`, operation: "template-use", input: { body }, done: `made the project "${name}"`, whole: true,
      after: (answer) => {
        const id = /name="ol-project_id"[^>]*content="([0-9a-f]{24})"/.exec(String(answer))?.[1] ?? "";
        const called = decodeEntities(/name="ol-projectName"[^>]*content="([^"]*)"/.exec(String(answer))?.[1] ?? name);
        return { project: id || "see `projects list`", name: called, ...(id ? { page: pageOf(id) } : {}) };
      },
      check: `${BIN} projects list`, help: [`See its files: \`${BIN} files tree ${word(name)}\``],
    };
  },
});
const templates: Group = { name: "templates", summary: "The gallery of templates: search, look at one, make a project of it", subcommands: { list: recent, search: find, tags, view: read, pdf, use }, fallback: "list" };
export default templates;
