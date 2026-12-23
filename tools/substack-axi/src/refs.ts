import { dict, dicts, fail, guessing, isAxiError, isDict, str, usage, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { BIN, HOME, hostOf, pubKey, short, who, authorOf } from "./format.ts";
import { bodyText } from "./rich.ts";
import { myId, site } from "./site.ts";

/**
 * What a caller names, as Substack needs it. A post, a note, a person and a publication are taken the way the lists print
 * them (`p-1`, `c-2`, `@handle`, `importai`) or as the address of their page.
 */

const url = (given: string): URL | undefined => {
  try {
    return /^https?:\/\//i.test(given) ? new URL(given) : /^[\w-]+(\.[\w-]+)+\//.test(given) ? new URL(`https://${given}`) : undefined;
  } catch {
    return undefined;
  }
};
const own = (address: URL): boolean => /^(?:www\.|open\.)?substack\.com$/i.test(address.hostname);

export const POST = { name: "post", desc: "A post: `p-<id>` as the lists print it, or its address", required: true };
export const NOTE = { name: "note", desc: "A note or comment: `c-<id>` as the lists print it, or its address", required: true };
export const PERSON = { name: "person", desc: "A person: `@handle`, or the address of the profile; `me` is the account itself", required: true };
export const PUB = { name: "publication", desc: "A publication: its name below substack.com (`importai`), its address, or its id", required: true };

/** Which post: its id, or its name on the publication's own host. */
export function postRef(given = ""): { id: string } | { slug: string; space: string } {
  const text = given.trim();
  const plain = /^(?:p-)?(\d+)$/.exec(text)?.[1];
  if (plain) return { id: plain };
  const address = url(text);
  const id = address && own(address) ? /\/p-(\d+)(?:\/|$)/.exec(address.pathname)?.[1] : undefined;
  if (id) return { id };
  const shared = address && own(address) ? /^\/pub\/([\w-]+)\/p\/([^/]+)/.exec(address.pathname) : undefined;
  if (shared) return { space: shared[1] as string, slug: shared[2] as string };
  const slug = address && !own(address) ? /^\/p\/([^/]+)/.exec(address.pathname)?.[1] : undefined;
  if (address && slug) return { space: spaceOf(address.hostname), slug };
  return usage(`'${text}' names no post`, ["Give the id as the lists print it (`p-218875501`), or the post's address (`https://<publication>.substack.com/p/<name>`)"]);
}

/** Which note or comment. */
export function noteRef(given = ""): string {
  const text = given.trim();
  const id = /^(?:c-)?(\d+)$/.exec(text)?.[1] ?? /\/(?:note\/c-|comments?\/)(\d+)/.exec(url(text)?.pathname ?? "")?.[1];
  return id ?? usage(`'${text}' names no note`, ["Give the id as the lists print it (`c-419520417`), or the note's address (`https://substack.com/@<handle>/note/c-<id>`)"]);
}

/** A publication's name as an address holds it: the name below substack.com, or its own domain. */
const spaceOf = (host: string): string => /^([\w-]+)\.substack\.com$/i.exec(host)?.[1]?.toLowerCase() ?? host.toLowerCase();

/** The post itself, whole, with the publication it is in. A name in an address needs a request more, the first time only. */
export async function loadPost(given = ""): Promise<{ id: string; post: Dict; publication: Dict }> {
  const ref = postRef(given);
  const read = (id: string): Promise<unknown> => api.call("post-one", { path: { id } });
  const answer = dict("id" in ref ? await read(ref.id) : (await guessing(site, `post ${ref.space}/${ref.slug}`, async () => str(dict(await api.call("post-slug", { path: { slug: ref.slug }, space: ref.space })).id), read)).answer);
  const post = dict(answer.post);
  return { id: str(post.id), post, publication: dict(answer.publication) };
}

export async function loadNote(given = ""): Promise<{ id: string; item: Dict; comment: Dict }> {
  const id = noteRef(given);
  const item = dict(dict(await api.call("note-one", { path: { id } })).item);
  return { id, item, comment: dict(item.comment) };
}

export const postName = (post: Dict, publication: Dict): string => `post p-${str(post.id)} "${short(post.title)}" in ${str(publication.name) || pubKey(publication)}`;
/** A note in words; a comment says that it is one. */
export const noteName = (comment: Dict): string => `${comment.post_id ? "comment" : "note"} c-${str(comment.id)} by ${who(authorOf(comment))}: ${short(bodyText(comment), false, 120)}`;

/** The handle in what a caller gives, without the @. */
export async function handleRef(given = ""): Promise<string> {
  const text = given.trim();
  if (text === "me") return (api.client().user ?? (await site.hooks.whoami(api.client()))).name.replace(/^@/, "");
  const handle = /^@?([\w.-]+)$/.exec(text)?.[1] ?? (/^\/@([\w.-]+)/.exec(url(text)?.pathname ?? "")?.[1]);
  return handle ?? usage(`'${text}' names no person`, ["Give the handle (`@importai`), or the address of the profile (`https://substack.com/@importai`)"]);
}

export async function loadPerson(given = ""): Promise<Dict> {
  const handle = await handleRef(given);
  try {
    return dict(await api.call("person-one", { path: { handle } }));
  } catch (error) {
    if (isAxiError(error) && error.code === "NOT_FOUND") fail("NOT_FOUND", `nobody on Substack has the handle @${handle}`, [`Run \`${BIN} search people "<name>"\` to find somebody`]);
    throw error;
  }
}
/** The number of a person, for the lists that ask for it; the account's own is known without a request. */
export async function personId(given: string, use: (id: string) => Promise<unknown>): Promise<{ id: string; answer: unknown }> {
  if (given.trim() === "me") {
    const id = await myId(api.client());
    return { id, answer: await use(id) };
  }
  const { key, answer } = await guessing(site, `person ${(await handleRef(given)).toLowerCase()}`, async () => str((await loadPerson(given)).id), use);
  return { id: key, answer };
}

/** A publication: its number, or the host it answers on. */
export function pubRef(given = ""): { id: string } | { space: string } {
  const text = given.trim();
  if (/^\d+$/.test(text)) return { id: text };
  const address = url(text.replace(/\/?$/, "/"));
  const shared = address && own(address) ? /^\/pub\/([\w-]+)/.exec(address.pathname)?.[1] : undefined;
  if (shared) return { space: shared };
  if (address && !own(address)) return { space: spaceOf(address.hostname) };
  if (/^[a-z0-9][a-z0-9-]*$/i.test(text)) return { space: text.toLowerCase() };
  return usage(`'${text}' names no publication`, ["Give its name below substack.com (`importai`), its address (`https://www.interconnects.ai`), or its id"]);
}

/** The number behind a publication's name: its newest post carries it. */
export async function pubId(given: string): Promise<string> {
  const ref = pubRef(given);
  if ("id" in ref) return ref.id;
  const posts = dicts(dict(await api.call("publication-newest", { space: ref.space })).posts);
  return str(posts[0]?.publication_id) || fail("NOT_FOUND", `${ref.space} has published nothing yet, so its number is not to be found by its name`, [`Find it with \`${BIN} search pubs "<name>"\` and give the number in the column \`number\``]);
}

/** Read something of a publication by its number, at once when the number was found before. */
export async function ofPub<Answer>(given: string, use: (id: string) => Promise<Answer>): Promise<{ id: string; answer: Answer }> {
  const ref = pubRef(given);
  if ("id" in ref) return { id: ref.id, answer: await use(ref.id) };
  const { key, answer } = await guessing(site, `publication ${ref.space}`, () => pubId(given), use);
  return { id: key, answer };
}

/** The host a publication's own pages are asked on. */
export async function spaceFor(given: string): Promise<string> {
  const ref = pubRef(given);
  return "space" in ref ? ref.space : pubKey(dict(dict(await api.call("publication-one", { path: { id: ref.id } })).pub));
}

/** The address of a publication's own pages, from what `spaceFor` gives. */
export const pubPage = (space: string, path: string): string => `https://${hostOf(space)}${path}`;

/** How a comment or a note is answered: a comment under a post by its own request, a note through the page. */
export const answerCommand = (comment: Dict, ref = `c-${str(comment.id)}`): string => (comment.post_id ? `${BIN} post comment p-${str(comment.post_id)} --to ${ref} --text "<text>"` : `${BIN} note reply ${ref} --text "<text>"`);

export const notePage = (comment: Dict): string => `${HOME}/@${str(authorOf(comment).handle) || "i"}/note/c-${str(comment.id)}`;
export const isMine = async (comment: Dict): Promise<boolean> => str(comment.user_id ?? (isDict(comment.user) ? comment.user.id : "")) === (await myId(api.client()));

/** The sign of a reaction, once it is sure that Substack knows its name: it would keep an unknown one without a word. */
export async function signOf(reaction: string): Promise<string> {
  return str(dict(dict(await api.call("reaction-names")).reactionTypes)[reaction]) || usage(`Substack has no reaction '${reaction}'`, [`Run \`${BIN} chat reactions --search <word>\` for the names`]);
}
