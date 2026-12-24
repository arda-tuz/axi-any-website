import { dict, dicts, list, str, type Dict } from "axi-site-kit";
import type { Fake } from "axi-site-kit/testing";
import { args, desk, last, missing, newId, refused, said, type Desk } from "../block/fake.ts";
import { toMarkdown, toRich } from "../block/inline.ts";

/** Memories are rows of a database that Notion makes with the first one, beside a page about the user. */
export default function install(fake: Fake): Desk & { empty: (now: boolean) => void } {
  const world = desk(fake, "memory");
  const { all, get, make, on } = world;
  const source = "0e0eab00-0000-4000-8000-00000000ab02";
  const aboutId = "0e0eab00-0000-0000-8000-00000000ab01";
  let about = "deneme likes tea";
  let none = false;
  const memories = (): Dict[] => all("block").filter((one) => one.type === "page" && one.alive !== false && dict(one.properties).type).sort((a, b) => Number(b.last_edited_time) - Number(a.last_edited_time));
  const titleOf = (page: Dict): string => toMarkdown(dict(page.properties).title);
  const typeOf = (page: Dict): string => str(list(list(dict(page.properties).type)[0])[0]);
  const write = (page: Dict, text: string): void => void (page.content = text.split("\n").filter(Boolean).map((line) => make("text", str(page.id), { properties: { title: toRich(line) } }).id));
  const textOf = (page: Dict): string => list(page.content).map((id) => toMarkdown(dict(get("block", str(id))?.properties).title)).join("\n");
  // Memories come in the order of their last change, which a clock of its own keeps apart.
  let clock = 1767299000000;
  const touch = (page: Dict): Dict => Object.assign(page, { last_edited_time: (clock += 60_000) });

  on("memory-fetch", () => {
    const page = `<page url="https://app.notion.com/p/${aboutId.replace(/-/g, "")}" icon="x">\n<properties>\n{"title":"About Sample Reader"}\n</properties>\n<content>\n${about}\n</content>\n</page>`;
    const text = none ? "There are no memories yet." : `The user's About page, then their Memories database.\n\n${page}\n\n<database url="https://app.notion.com/p/0e0e0a8558ed44e186084288aaa3254e" inline="false">\n<data-source url="collection://${source}">\n</data-source>\n</database>`;
    return said({ metadata: { type: "memory" }, title: "Notion Memory", url: "https://app.notion.com/p/0e0e0a8558ed44e186084288aaa3254e", text });
  });
  on("rest-memories", ({ body }) => {
    const { filter, page_size, start_cursor } = dict(body);
    const type = str(dict(dict(filter).select).equals);
    const rows = memories().filter((one) => !type || typeOf(one) === type);
    const from = Number(start_cursor ?? 0);
    const to = from + Number(page_size);
    return { body: { object: "list", results: rows.slice(from, to).map((one) => ({ object: "page", id: one.id })), next_cursor: to < rows.length ? String(to) : null, has_more: to < rows.length, type: "page_or_data_source", page_or_data_source: {}, request_id: newId() }, unchecked: true };
  });
  on("mcp-memory-add", (request) => {
    const { parent, pages } = args(request);
    const [given = {}] = dicts(pages);
    const { title, Type } = dict(given.properties);
    if (parent !== "memory") return refused("Unknown parent.");
    none = false;
    const page = touch(make("page", source, { properties: { title: [[title]], type: [[Type]] } }));
    write(page, str(given.content));
    return said({ pages: [{ id: page.id, url: `https://app.notion.com/p/${str(page.id).replace(/-/g, "")}`, properties: { Type, Title: title } }] });
  });
  on("mcp-memory-change", (request) => {
    const { page_id, command, properties, new_str } = args(request);
    if (str(page_id).replace(/-/g, "") === aboutId.replace(/-/g, "")) {
      about = str(new_str);
      return said({ page_id: aboutId });
    }
    const page = get("block", str(page_id));
    if (!page) return refused("Could not find the page.");
    const { Title, Type } = dict(properties);
    if (command === "replace_content") write(page, str(new_str));
    page.properties = { ...dict(page.properties), ...(Title ? { title: [[Title]] } : {}), ...(Type ? { type: [[Type]] } : {}) };
    touch(page);
    return said({ page_id: page.id });
  });
  on("mcp-memory-search", (request) => {
    const { query, limit } = args(request);
    const hits = memories().filter((one) => `${titleOf(one)} ${textOf(one)}`.toLowerCase().includes(str(query).toLowerCase()));
    return said({ results: hits.slice(0, Number(limit)).map((one) => ({ id: one.id, title: titleOf(one), url: `https://app.notion.com/p/${str(one.id).replace(/-/g, "")}`, snippet: `**${textOf(one)}**` })) });
  });
  for (const name of ["rest-page-update", "memory-page-update"]) on(name, (request) => {
    const page = get("block", last(request));
    if (!page) return missing("page", last(request));
    page.alive = dict(request.body).in_trash !== true;
    return { body: { object: "page", id: page.id, in_trash: true, request_id: newId() }, unchecked: true };
  });
  return Object.assign(world, { empty: (now: boolean) => void (none = now) });
}
