import { decodeEntities, fail, flagBool, flagInt, flagString, htmlText, isAxiError, str, usage, view, type Command, type Group } from "axi-site-kit";
import { BIN, HOME, short, word } from "../../format.ts";
import { partOf, plain } from "../../plain.ts";
import { defineRows } from "../../rows.ts";
import { search } from "../../search.ts";
import { api } from "./api.ts";

const find = defineRows(
  { path: "learn search", summary: "Search Overleaf's help: LaTeX, packages, error messages, the editor", name: "pages", noun: "place", key: "read", columns: ["section", "says"], limit: 10, positionals: [{ name: "words", desc: "What to look for", required: true, variadic: true }], examples: [`${BIN} learn search table multirow`, `${BIN} learn search undefined control sequence`] },
  async (parsed, full) => {
    const words = parsed.positionals.join(" ");
    const { hits, total } = await search("learn-wiki", words, flagBool(parsed, "all") ? 1000 : (flagInt(parsed, "limit") ?? 10) + (flagInt(parsed, "offset") ?? 0), 0, ["pageName", "sectionName", "content", "kb"]);
    return { view: view(`Overleaf's help, searched for '${words}'`, "best first"), rows: hits.map((one) => ({ read: `${one.kb ? "how-to" : "latex"}/${str(one.pageName)}`, section: str(one.sectionName) || "-", says: short(decodeEntities(str(one.content)).replace(`${str(one.sectionName)}\n`, ""), full, 200) })), total, page: `${HOME}/learn`, open: `${BIN} learn read '<read>'`, command: `${BIN} learn search ${word(words)}`, emptyScope: `for '${words}'`, help: [`One section alone: \`${BIN} learn read '<read>' --section '<section>'\``] };
  },
);

interface Page { title: string; address: string; text: string; section?: string }
/** A page of the wiki on LaTeX. The table of contents and the marks for editing say nothing that the headings do not. */
function wiki(html: string, address: string, name: string): Page {
  const from = html.indexOf("mw-parser-output");
  const body = html
    .slice(html.indexOf(">", from) + 1, html.indexOf("</main>", from))
    .replace(/<div id="toc"[\s\S]*?<\/ul>\s*<\/div>/, "")
    .replace(/<span class="mw-editsection">[\s\S]*?<\/span><\/span>/g, "")
    .replace(/<h([2-4])[^>]*>([\s\S]*?)<\/h\1>/g, (_all, level: string, text: string) => `<p>${"#".repeat(Number(level) - 1)} ${text}</p>`);
  // "Open this example in Overleaf" carries the whole example a second time, in its address.
  const text = htmlText(body, { origin: HOME }).replace(/\s*\(https:\/\/www\.overleaf\.com\/(?:docs|project\/new\/template)[^)]*\)/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return { title: htmlText(/<div class="page-header"><h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? name).trim(), address, text };
}
/** A page of docs.overleaf.com: Markdown, with the marks of GitBook around steps, pictures and notes. */
async function docs(moved: URL): Promise<Page> {
  const [a = "", b = "", c = "", d = "", e = ""] = `${moved.pathname.replace(/^\/|\/$/g, "") || "index"}.md`.split("/");
  const raw = String(await api.call(e ? "docs-page-5" : d ? "docs-page-4" : c ? "docs-page-3" : b ? "docs-page-2" : "docs-page", { path: { a, b, c, d, e } }));
  if (raw.startsWith("# Page Not Found")) fail("NOT_FOUND", `the help has no page ${moved.pathname}`, [`Search: \`${BIN} learn search "<words>"\``]);
  const marked = raw
    .replace(/^> For the complete documentation index.*\n+/, "")
    .replace(/<figure>[\s\S]*?<\/figure>/g, (all) => (/alt="([^"]+)"/.exec(all)?.[1] ? `[image: ${/alt="([^"]+)"/.exec(all)?.[1]}]` : ""))
    .replace(/<summary>([\s\S]*?)<\/summary>/g, "## $1")
    .replace(/<\/?(?:strong|em|b|i)>/g, "")
    .replace(/<\/?details>\n?|\{%[^%]*%\}\n?/g, "")
    // The last part tells a program to ask GitBook's own assistant.
    .replace(/\n---\s*\n+#+ Agent Instructions[\s\S]*$|\n#+ Agent Instructions[\s\S]*$/, "");
  const text = decodeEntities(marked).replace(/\n{3,}/g, "\n\n").trim();
  const title = /^# (.+)$/m.exec(text)?.[1] ?? moved.pathname;
  return { title, address: moved.href, text: text.replace(/^# .+\n+/, ""), ...(moved.hash ? { section: moved.hash.slice(1).replace(/-/g, " ") } : {}) };
}
const plainly = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const read: Command = {
  spec: { path: "learn read", screen: { none: "the text of a help page" }, summary: "Read a page of Overleaf's help, with its LaTeX examples", positionals: [{ name: "page", desc: "`latex/Tables` or `how-to/...` as `learn search` prints it, or its address", required: true, variadic: true }], flags: [{ name: "section", type: "string", value: "<words>", desc: "Only the section whose heading has these words" }, { name: "full", type: "boolean", desc: "All of a long page" }], examples: [`${BIN} learn read latex/Tables --section "multi-page"`] },
  run: async (parsed) => {
    const given = decodeURIComponent(parsed.positionals.join(" ").replace(/^https?:\/\/www\.overleaf\.com\/learn\//, ""));
    // An address may end in the name of a section.
    const [name = "", anchor = ""] = given.split("#");
    const one = name.startsWith("https://docs.overleaf.com/") ? await docs(new URL(name.replace(/\.md$/, ""))) : await load(name);
    const wanted = flagString(parsed, "section") ?? (anchor || one.section);
    let text = one.text;
    const headings = [...text.matchAll(/^(#{1,4}) (.+)$/gm)];
    if (wanted) {
      const at = headings.findIndex((each) => plainly(each[2] as string).includes(plainly(wanted)));
      if (at < 0 && flagString(parsed, "section")) usage(`the page has no section '${wanted}'`, [`Its sections: ${headings.map((each) => each[2]).join(", ")}`]);
      const start = headings[at];
      if (start) text = text.slice(start.index, headings.slice(at + 1).find((each) => (each[1] as string).length <= (start[1] as string).length)?.index).trim();
    }
    const top = Math.min(...headings.map((each) => (each[1] as string).length));
    const part = partOf(text, undefined, flagBool(parsed, "full") ? Number.MAX_SAFE_INTEGER : 12_000);
    return plain(parsed, { title: one.title, page: one.address, sections: text === one.text ? headings.filter((each) => each[1]?.length === top).map((each) => each[2]).join(", ") || undefined : undefined, help: part.last < part.of ? "this is the beginning: --section gives one part, --full all" : undefined }, part.text);
  },
};
async function load(given: string): Promise<Page> {
  const [, place = "latex", name = ""] = /^(?:(latex|how-to|kb)\/)?(.+)$/.exec(given) ?? [];
  const path = { section: place === "kb" ? "how-to" : place, page: name.replace(/ /g, "_") };
  try {
    return wiki(String(await api.call("learn-page", { path })), `${HOME}/learn/${path.section}/${encodeURI(path.page).replace(/\?/g, "%3F")}`, name);
  } catch (error) {
    const moved = isAxiError(error) ? /moved to (https:\/\/docs\.overleaf\.com\/\S+)/.exec(error.message)?.[1] : undefined;
    if (!moved) throw error;
    return docs(new URL(moved));
  }
}
const learn: Group = { name: "learn", summary: "Overleaf's help on LaTeX and on the editor: search, read", subcommands: { search: find, read }, fallback: "search" };
export default learn;
