import { dict, dicts, num, str, type Dict } from "axi-site-kit";
import { wholeRow } from "../../post.ts";

/**
 * An article as Markdown. X stores it as blocks of text; pictures, posts, tables, code and lines are "entities" of
 * blocks without text. A kind of block or entity that is not known here is printed as it is, never left out.
 */
export interface Media {
  /** 0 is the cover. */
  n: number;
  kind: "cover" | "photo" | "video" | "gif";
  id: string;
  size: string;
  url: string;
  ext: string;
  caption: string;
}
export type Embedded = Map<string, { post?: Dict | undefined; why: string }>;

function mediaOf(n: number, holder: Dict, caption: string): Media {
  const info = dict(holder.media_info);
  const still = isStill(info) ? info : dict(info.preview_image);
  const size = `${num(still.original_img_width)}x${num(still.original_img_height)}`;
  if (isStill(info)) {
    const address = str(info.original_img_url);
    const ext = /\.(\w+)$/.exec(address)?.[1] ?? "jpg";
    return { n, kind: n === 0 ? "cover" : "photo", id: str(holder.media_id), size, url: address ? `${address.replace(/\.\w+$/, "")}?format=${ext}&name=orig` : "-", ext, caption };
  }
  const best = dicts(info.variants).filter((v) => v.content_type === "video/mp4").sort((a, b) => num(b.bit_rate) - num(a.bit_rate))[0];
  return { n, kind: /gif/i.test(str(info.__typename)) ? "gif" : "video", id: str(holder.media_id), size, url: str(best?.url) || "-", ext: "mp4", caption };
}
const isStill = (info: Dict): boolean => str(info.original_img_url) !== "";

const entitiesOf = (article: Dict): Map<string, Dict> => new Map(dicts(dict(article.content_state).entity_map).map((entity) => [String(entity.key), dict(entity.value)]));
const blocksOf = (article: Dict): Dict[] => dicts(dict(article.content_state).blocks);
/** The entities of a block, in the order of the text. */
const inBlock = (block: Dict, entities: Map<string, Dict>): Dict[] => dicts(block.entity_ranges).map((range) => dict(entities.get(String(range.key))));

/** The cover, then every picture and video in the order of the text. */
export function mediaIn(article: Dict): Media[] {
  const files = new Map(dicts(article.media_entities).map((media) => [str(media.media_id), media]));
  const entities = entitiesOf(article);
  const cover = dict(dict(article.cover_media_results).result);
  const out: Media[] = Object.keys(cover).length ? [mediaOf(0, cover, "")] : [];
  let n = 0;
  for (const block of blocksOf(article)) {
    for (const entity of inBlock(block, entities)) {
      if (entity.type !== "MEDIA") continue;
      for (const item of dicts(dict(entity.data).media_items)) out.push(mediaOf(++n, files.get(str(item.media_id)) ?? { media_id: str(item.media_id), media_info: { original_img_url: "" } }, str(dict(entity.data).caption)));
    }
  }
  return out;
}

export const postsInside = (article: Dict): string[] => {
  const entities = entitiesOf(article);
  return [...new Set(blocksOf(article).flatMap((block) => inBlock(block, entities)).filter((entity) => entity.type === "TWEET").map((entity) => str(dict(entity.data).tweet_id)).filter(Boolean))];
};

const MARKS: Record<string, string> = { Bold: "**", Italic: "_", Strikethrough: "~~", Code: "`" };
const HEADINGS: Record<string, string> = { "header-one": "##", "header-two": "###", "header-three": "####", "header-four": "#####", "header-five": "######", "header-six": "######" };

/** The text of a block with its links and its bold and italic parts. X counts places in characters, not in UTF-16 units. */
function inline(block: Dict, entities: Map<string, Dict>, plain: boolean): string {
  const characters = [...str(block.text)];
  const links = dicts(block.entity_ranges).flatMap((range) => {
    const entity = dict(entities.get(String(range.key)));
    const url = str(dict(entity.data).url);
    return entity.type === "LINK" && url ? [{ from: num(range.offset), to: num(range.offset) + num(range.length), url }] : [];
  });
  const styles = plain ? [] : dicts(block.inline_style_ranges).map((range) => ({ from: num(range.offset), to: num(range.offset) + num(range.length), mark: MARKS[str(range.style)] ?? "" }));
  const cuts = [...new Set([0, characters.length, ...[...links, ...styles].flatMap(({ from, to }) => [from, to])])].filter((at) => at >= 0 && at <= characters.length).sort((a, b) => a - b);
  const styled = (from: number, to: number): string => {
    let out = "";
    for (let i = cuts.indexOf(from); (cuts[i] as number) < to; i++) {
      const [a, b] = [cuts[i] as number, cuts[i + 1] as number];
      const text = characters.slice(a, b).join("");
      const marks = [...new Set(styles.filter((s) => s.from <= a && s.to >= b).map((s) => s.mark))].filter(Boolean);
      // A mark next to a space is no mark in Markdown.
      const [, before = "", core = "", after = ""] = /^(\s*)(.*?)(\s*)$/s.exec(text) ?? [];
      out += core ? `${before}${marks.join("")}${core}${[...marks].reverse().join("")}${after}` : text;
    }
    return out;
  };
  let out = "";
  let at = 0;
  for (const link of links.sort((a, b) => a.from - b.from)) {
    if (link.from < at) {
      // Two links on the same words: the second one follows them.
      out += ` (${link.url})`;
      continue;
    }
    const said = characters.slice(link.from, link.to).join("");
    const bare = (address: string): string => address.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
    out += styled(at, link.from) + (bare(said.trim()) === bare(link.url) ? said.replace(said.trim(), link.url) : `[${styled(link.from, link.to)}](${link.url})`);
    at = link.to;
  }
  return out + styled(at, characters.length);
}

function embeddedPost(id: string, posts: Embedded): string {
  const { post, why } = posts.get(id) ?? { why: "not read" };
  if (!post) return `> Post ${id} (${why})`;
  const row = wholeRow(post) as Record<string, unknown>;
  return [`Post ${row.id} by ${row.by}, ${row.at}:`, ...String(row.text).split("\n"), ...(row.attached === "-" ? [] : [`[${String(row.attached).replace(/\n/g, " / ")}]`])].map((line) => `> ${line}`).join("\n");
}

/** `address` says where a picture is: its address on the web, or a file beside the text. */
export function markdown(article: Dict, posts: Embedded, address: (media: Media) => string = (media) => media.url): string {
  const entities = entitiesOf(article);
  const media = mediaIn(article);
  let next = media[0]?.kind === "cover" ? 1 : 0;
  const shown = (file: Media): string => {
    const target = address(file);
    const said = file.caption.replace(/\s*\n\s*/g, " / ");
    if (target === "-") return `(${file.kind} ${file.id}: X gives no file${said ? `; caption: ${said}` : ""})`;
    // A long caption is text of its own, below the picture as on the page.
    const label = file.kind === "cover" ? "cover" : `${file.kind} ${file.n}`;
    return `${file.kind === "photo" || file.kind === "cover" ? "!" : ""}[${label}](${target})${said ? `\n_${said}_` : ""}`;
  };
  const special = (entity: Dict): string => {
    const data = dict(entity.data);
    if (entity.type === "MEDIA") return dicts(data.media_items).map(() => shown(media[next++] as Media)).join("\n\n");
    if (entity.type === "TWEET") return embeddedPost(str(data.tweet_id), posts);
    if (entity.type === "DIVIDER") return "---";
    if (entity.type === "MARKDOWN") return str(data.markdown).trim();
    return `(${str(entity.type) || "unknown part"}: ${JSON.stringify(data)})`;
  };
  const out: string[] = [];
  let list = "";
  const counters: number[] = [];
  for (const block of blocksOf(article)) {
    const type = str(block.type);
    const depth = num(block.depth);
    const isList = type.endsWith("list-item");
    if (!isList) counters.length = 0;
    let said: string;
    if (type === "atomic") {
      const rest = str(block.text).trim();
      said = [...inBlock(block, entities).map(special), ...(rest ? [rest] : [])].join("\n\n");
    } else if (isList) {
      counters.length = depth + 1;
      counters[depth] = type === "ordered-list-item" ? (counters[depth] ?? 0) + 1 : 0;
      const bullet = type === "ordered-list-item" ? `${counters[depth]}. ` : "- ";
      const indent = "   ".repeat(depth);
      said = `${indent}${bullet}${inline(block, entities, false).replace(/\n/g, `\n${indent}${" ".repeat(bullet.length)}`)}`;
    } else if (type === "blockquote") said = inline(block, entities, false).split("\n").map((line) => `> ${line}`).join("\n");
    else if (type === "code-block") said = `\`\`\`\n${str(block.text)}\n\`\`\``;
    else if (HEADINGS[type]) said = `${HEADINGS[type]} ${inline(block, entities, true).replace(/\s*\n\s*/g, " ").trim()}`;
    else said = inline(block, entities, false);
    if (!said.trim()) continue;
    // Items of one list stand together; everything else is a paragraph of its own.
    if (out.length) out.push(isList && list === type ? "\n" : "\n\n");
    out.push(said.trimEnd());
    list = isList ? type : "";
  }
  return out.join("");
}
