import { dict, dicts, num, str, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { factsOf, knownInactive } from "./known.ts";
import { preview } from "./text.ts";
import { htmlText } from "./render.ts";

/**
 * The names a person knows for the ids in a target: `class mxx... (DEMO 100)`, `@49 "Its summary"`.
 * `hooks.describeTarget` of src/site.ts puts them into the `target` of every write and every dry run,
 * so that a wrong class or a wrong post number shows before anything is sent.
 *
 * Course numbers come from what the account's pages said lately (src/known.ts); a class it lacks
 * costs one read of the class page. A title comes
 * from a post this run has read, else from the feed list, which leaves every unread mark as it is
 * (opening the post would not).
 */

async function courseNumber(nid: string): Promise<string> {
  const kept = factsOf(nid)?.number;
  if (kept) return kept;
  const { readClassPage } = await import("./class-page.ts");
  return (await readClassPage(nid)).courseNumber;
}

const titles = new Map<string, string>();

/** A post this run has read, by its number and its id. */
export function rememberPost(nid: string, post: Dict): void {
  const subject = preview(htmlText(dict(dicts(post.history)[0]).subject ?? post.subject), 80);
  if (!subject) return;
  if (num(post.nr)) titles.set(`${nid} ${num(post.nr)}`, subject);
  if (str(post.id)) titles.set(`${nid} ${str(post.id)}`, subject);
}

const PAGE = 170;

/** Reads the feed until it has named these posts, or to its end. */
async function readTitles(nid: string, refs: string[]): Promise<void> {
  for (let offset = 0; offset < 50 * PAGE && refs.some((ref) => !titles.has(`${nid} ${ref}`)); offset += PAGE) {
    const answer = dict(await api.call("feed-rows", { body: { nid, sort: "date_desc", offset, limit: PAGE } }));
    for (const item of dicts(answer.feed)) rememberPost(nid, item);
    if (answer.more !== true || !dicts(answer.feed).length) return;
  }
}

const CLASS_ID = /\bclass ((?=[a-z]*\d)[a-z0-9]{8,20})\b(?! \()/;
const POST = /(?:@(\d+)|\bpost ((?=[a-z]*\d)[a-z0-9]{10,20}))(_i?f\d+)?(?! ")(?=\s|$|,|:)/g;

export async function describeTarget(target: string, { dryRun }: { dryRun: boolean }): Promise<string> {
  const nid = CLASS_ID.exec(target)?.[1] ?? /\(class ((?=[a-z]*\d)[a-z0-9]{8,20})\)/.exec(target)?.[1];
  if (!nid) return target;
  const refs = [...target.matchAll(POST)].map((m) => ({ ref: (m[1] ?? m[2]) as string, part: Boolean(m[3]), at: m.index + m[0].length }));
  const [number, listed] = await Promise.all([courseNumber(nid).catch(() => ""), readTitles(nid, refs.map((one) => one.ref)).then(() => true, () => false)]);
  const posts = refs.map(({ ref, part, at }) => {
    const title = titles.get(`${nid} ${ref}`);
    return { at, text: title ? (part ? ` (post "${title}")` : ` "${title}"`) : listed && dryRun ? " (the feed lists no such post: check the number)" : "" };
  });
  let out = target;
  for (const { at, text } of posts.reverse()) out = out.slice(0, at) + text + out.slice(at);
  if (number && !out.includes(number)) out = out.replace(CLASS_ID, (whole) => `${whole} (${number})`);
  return dryRun && knownInactive(nid) ? `${out}; the class is inactive: the site takes no posts, answers, followups, edits or marks there` : out;
}
