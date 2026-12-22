import { dict, dicts, isAxiError, num, plural, preview, savedDefault, str, type Output } from "axi-site-kit";
import { api } from "../../api.ts";
import { BIN, htmlText, when } from "../../piazza.ts";
import { site } from "../../site.ts";

/**
 * This group's part of the home view: the unread posts of the saved class, newest first, as the
 * page's Unread filter lists them (one request, sent with the site's part; it marks nothing read).
 */
export default async function home(): Promise<Output> {
  const nid = savedDefault(site, "class")?.value;
  if (!nid) return {};
  let answer: Record<string, unknown>;
  try {
    answer = dict(await api.call("posts-filter", { body: { nid, sort: "date_desc", unread: 1, hidden: "both" } }));
  } catch (error) {
    // The rest of the home view still shows; a session that is gone is reported as such by the site's part.
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { unread: `not read: ${error.message} (${error.code})`, help: [`Run \`${BIN} feed --filter unread --class ${nid}\` to try again`] };
  }
  const unread = dicts(answer.feed).filter((item) => item.is_new === true);
  if (!unread.length) return { unread: `no unread posts in class ${nid}`, help: [`Run \`${BIN} feed\` for the class feed`] };
  const shown = unread.slice(0, 5);
  return {
    unread: shown.length < unread.length ? `${shown.length} of ${plural(unread.length, "unread post")} in class ${nid}, newest first` : `${plural(unread.length, "unread post")} in class ${nid}, newest first`,
    open: `\`${BIN} post-read view <id>\``,
    unread_posts: shown.map((item) => ({ id: `@${num(item.nr)}`, type: str(item.type), subject: preview(htmlText(str(item.subject)), 80), date: when(item.updated) })),
    help: [`Run \`${BIN} feed --filter unread\` for every unread post`, `Run \`${BIN} feed\` for the class feed`, `Run \`${BIN} feed glance\` for Class at a Glance`, `Run \`${BIN} resources\` for its Resources, \`${BIN} files\` for every file, \`${BIN} account classes\` for the other classes`],
  };
}
