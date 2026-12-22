import { fail, usage } from "axi-site-kit";

/** How a command names a post, a person and a thing picked by name. One rule for all groups. */

/** A post: its id, or any link to it (`https://x.com/<name>/status/<id>`, also with `/photo/1`, also twitter.com). */
export function postId(given: string): string {
  const id = /(?:^|\/status(?:es)?\/)(\d{5,25})(?:$|[/?#])/.exec(given.trim())?.[1];
  if (!id) usage(`'${given}' is not a post: give its id or its link`, ["A post's id is the number in its link: https://x.com/<name>/status/<id>"]);
  // X counts posts in 63 bits; above that it answers with an error of its own parser.
  if (BigInt(id as string) >= 2n ** 63n) fail("NOT_FOUND", `there is no post ${id}: X gives no numbers that large`, ["A post's id is the number in its link: https://x.com/<name>/status/<id>"]);
  return id as string;
}

/** A person: `@name`, `name`, a profile link, or `id:<number>` for a user id. */
export type Person = { screenName: string } | { userId: string };
const RESERVED = new Set(["home", "explore", "notifications", "messages", "search", "settings", "i", "compose"]);
export function person(given: string): Person {
  const text = given.trim();
  const id = /^id:(\d{1,25})$/.exec(text)?.[1];
  if (id) return { userId: id };
  const name = /^(?:@|(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?)?([A-Za-z0-9_]{1,15})(?:$|[/?#])/.exec(text)?.[1];
  if (!name || RESERVED.has(name.toLowerCase())) usage(`'${given}' is not a person: give @name, a profile link, or id:<number>`);
  return { screenName: name as string };
}

/** One of a list, by id or by name (upper and lower case alike). Several of the same name: the caller must give the id. */
export function pick<T extends { id: string; name: string }>(items: T[], given: string, noun: string, listCommand: string): T {
  const text = given.trim();
  const byId = items.find((item) => item.id === text);
  if (byId) return byId;
  const same = items.filter((item) => item.name.localeCompare(text, undefined, { sensitivity: "accent" }) === 0);
  if (same.length === 1) return same[0] as T;
  if (same.length > 1) usage(`${same.length} ${noun}s are named '${text}': give the id (${same.map((item) => item.id).join(", ")})`);
  return usage(`no ${noun} is named '${text}'`, [`Run \`${listCommand}\` to see them all`]);
}
