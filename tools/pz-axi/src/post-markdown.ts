import { dict, dicts, num, plural, str, strings, type Dict } from "axi-site-kit";
import { factsOf } from "./known.ts";
import { postUrl, when } from "./piazza.ts";
import { audienceWords, current } from "./post.ts";
import { byline, contributors, followupsOf, instructorEndorsement, LEFT_OVER, showsSlot, type Teller } from "./post-view.ts";
import { htmlText, mdPieces, partsOf, typedTags } from "./render.ts";

/**
 * A post as one Markdown document: what the open post shows, with its answers, followups and
 * replies, and links to the copies of its files. What a reader's own state adds (read marks, the
 * account's favorites) is left out: the document changes when the post does.
 */

/** Where the copy of a file is, relative to the document; `undefined` when there is none. */
export type Copy = (address: string) => string | undefined;

const S3 = /(?:https:\/\/piazza\.com)?\/redirect\/s3\?[^\s)"'<>]+/g;
const whole = (address: string): string => new URL(address.replace(/&amp;/g, "&"), "https://piazza.com").href;
/** A path as a Markdown link takes it. */
export const linkTo = (path: string): string => path.replace(/[\s%()<>?#"\\]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
const label = (text: string): string => text.replace(/([[\]\\])/g, "\\$1").replace(/\s+/g, " ").trim();

/** A stored text as Markdown: its files linked to their copies, and a `<` the page shows as a character kept one. */
function text(stored: unknown, copy: Copy): string {
  const file = (address: string, name: string, image: boolean): string => {
    const path = copy(whole(address));
    // A picture's text is a leftover of the editor ("image.pngNaN"): its file name says more.
    const title = label((image && path ? path.split("/").pop() : name) || decodeURIComponent((path ?? address).split("/").pop() ?? "file"));
    return `${image ? "!" : ""}[${title}](${path === undefined ? address : linkTo(path)})`;
  };
  const linked = (address: string): string => {
    const path = copy(whole(address));
    return path === undefined ? whole(address) : linkTo(path);
  };
  const all = String(stored ?? "");
  return partsOf(all)
    .map((part) => {
      const shown = htmlText(all.slice(part.start, part.end), { file, markdown: true });
      // Code and formulas are as typed; elsewhere every `<` of an HTML text is a character by now, and in Markdown one of a tag the page does not draw.
      const escaped = (piece: string): string => (part.kind === "md" ? typedTags(piece, "\\<") : piece.replace(/<(?=[a-z/!?])/gi, "\\<"));
      return mdPieces(shown).map((piece) => (piece.kind === "text" ? escaped(piece.text.replace(S3, linked)) : piece.text)).join("");
    })
    .filter(Boolean)
    .join("\n\n");
}

const quoted = (body: string): string => body.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");
const thumbs = (uids: unknown, word: string): string => (strings(uids).length ? `, ${plural(strings(uids).length, word)}` : "");

/** `subject` and the texts of a poll's choices. */
const choices = (post: Dict, copy: Copy): string[] => dicts(dict(dicts(post.questions)[0]).answers).filter((one) => !one.deleted).map((one) => `- [ ] ${text(one.text, copy).replace(/\n+/g, " ")}`);

export function postMarkdown(post: Dict, ctx: Teller, copy: Copy): string {
  const nr = num(post.nr);
  const history = dicts(post.history);
  const type = str(post.type, "post");
  const facts: Array<[string, string]> = [
    ["type", post.status === "private" ? `private ${type}` : type],
    ["address", postUrl(ctx.nid, nr, post.id)],
    ["folders", strings(post.folders).map((one) => one.replace(/\u2215/g, " / ")).join(", ")],
    ["visible to", audienceWords(post, ctx.nid, factsOf(ctx.nid)?.groups, ctx.names)],
    ["by", contributors(history, ctx)],
    ["created", when(post.created)],
    ...(history.length > 1 ? ([["updated", `${when(current(post).created)} (${history.length} versions)`]] as Array<[string, string]>) : []),
    ...(post.is_pinned === true ? ([["pinned", "yes"]] as Array<[string, string]>) : []),
  ];
  const out: string[] = [
    `# @${nr} ${text(current(post).subject, copy).replace(/\s+/g, " ").trim()}`,
    facts.filter(([, value]) => value).map(([name, value]) => `- ${name}: ${value}`).join("\n"),
    text(current(post).content, copy) || "(empty)",
  ];
  const options = choices(post, copy);
  if (options.length) out.push(options.join("\n"));
  for (const [slot, title] of ([["s_answer", "Students' Answer"], ["i_answer", "Instructors' Answer"]] as const).filter(([one]) => showsSlot(post, one))) {
    const answer = dicts(post.children).find((child) => child.type === slot);
    if (!answer) {
      out.push(`## ${title}`, "(no answer yet)");
      continue;
    }
    const endorsed = instructorEndorsement(answer.tag_endorse_arr, ctx);
    out.push(`## ${title}`, `*${contributors(dicts(answer.history), ctx)}, ${when(current(answer).created)}${endorsed ? `, endorsed by ${endorsed}` : ""}${thumbs(answer.tag_endorse_arr, "endorsement")}*`, text(current(answer).content, copy) || "(empty)");
    if (type !== "question") out.push(`(${LEFT_OVER})`);
  }
  const followups = followupsOf(post);
  if (followups.length) out.push("## Followup Discussions");
  for (const { ref, item } of followups) {
    const state = dict(item.config).ionly ? "only visible to Instructors" : item.no_answer ? "Unresolved" : "Resolved";
    out.push(`### ${ref} (${state})`, `*${byline(item, ctx)}, ${when(item.created)}${thumbs(item.tag_good_arr, "helpful mark")}*`, text(item.subject, copy) || "(empty)");
    for (const child of dicts(item.children)) {
      if (child.type === "dupe") out.push(`*Marked a duplicate of this ${type} by ${byline(child, ctx)}, ${when(child.created)}*`);
      if (child.type === "feedback") out.push(quoted(`*${byline(child, ctx)}, ${when(child.created)}${thumbs(child.tag_good_arr, "helpful mark")}*\n\n${text(child.subject, copy) || "(empty)"}`));
    }
  }
  return `${out.join("\n\n")}\n`;
}
