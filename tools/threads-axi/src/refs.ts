import { dict, fail, guessing, isDict, str, usage, type Dict } from "axi-site-kit";
import { api, ask } from "./api.ts";
import { BIN, codeOf, nextOf, nodes, pk, pkOf, postName, threadPosts } from "./format.ts";
import { myId, site } from "./site.ts";

/** What a caller names, as Threads needs it: a post by the code of its address, a person by `@name`, or the address itself. */

const pathOf = (given: string): string => {
  const text = given.trim();
  const address = /^(?:https?:\/\/)?(?:www\.)?threads\.(?:com|net)(\/[^?#]*)/i.exec(text);
  return address?.[1] ?? "";
};

export const POST = { name: "post", desc: "A post: the code the lists print as `id`, or its address", required: true };
export const PERSON = { name: "person", desc: "A person: `@name`, or the address of the profile; `me` is the account itself", required: true };

/** The number of a post. The code in an address is the same number in another writing, so nothing is asked for it. */
export function postRef(given = ""): string {
  const text = given.trim();
  const code = /\/(?:post|t)\/([\w-]+)/.exec(pathOf(text))?.[1] ?? /^(?=.*[A-Za-z_-])[\w-]{9,60}$/.exec(text)?.[0];
  // A private account's posts have a longer code; its first eleven signs are the number as everywhere.
  if (code) return pkOf(code.slice(0, 11));
  const number = /^(\d{15,20})(?:_\d+)?$/.exec(text)?.[1];
  return number ?? usage(`'${text}' names no post`, ["Give the code the lists print as `id` (`DhOS5QrG8t5`), or the post's address (`https://www.threads.com/@<name>/post/<code>`)"]);
}
export const archivePart = (after: string | null): Promise<Dict> => ask("posts-archived", { first: 25, after });
/** An archived post answers no request for one post: the archive is where it stands. */
export async function inArchive(id: string): Promise<Dict | undefined> {
  for (let after: string | null = null; ; ) {
    const { archivedPostsFeed } = await archivePart(after);
    const found = nodes(archivedPostsFeed).flatMap(threadPosts).find((post) => pk(post) === id);
    const next = nextOf(archivedPostsFeed);
    if (found || !next) return found;
    after = next;
  }
}
interface Loaded {
  id: string;
  code: string;
  post: Dict;
  archived: boolean;
}
/** What Threads has of a post now, on the site or in the archive. */
export async function anywhere(id: string): Promise<{ post: Dict; archived: boolean } | undefined> {
  const { media } = await ask("post-one", { postID: id });
  if (isDict(media)) return { post: media, archived: false };
  const post = await inArchive(id);
  return post && { post, archived: true };
}
/** A post wherever it stands, the archive included: for reading it, deleting it, bringing it back. */
export async function loadAny(given = ""): Promise<Loaded> {
  const id = postRef(given);
  const found = await anywhere(id);
  return found ? { id, code: codeOf(id), ...found } : fail("NOT_FOUND", `there is no post ${codeOf(id)} that you can see: deleted, or by a private account you do not follow`, [`Run \`${BIN} search posts "<words>"\` or \`${BIN} people posts @<name>\` to find it`]);
}
/** A post that stands on the site. With an archived one Threads does nothing until it is back. */
export async function loadPost(given = ""): Promise<Loaded> {
  const found = await loadAny(given);
  if (found.archived) usage(`${postName(found.post)} is in your archive, where it can only be read, saved to a folder or deleted`, [`Bring it back first: \`${BIN} manage unarchive ${found.code}\``]);
  return found;
}

/** The name in what a caller gives, without the @. */
export async function nameRef(given = ""): Promise<string> {
  const text = given.trim();
  if (text === "me") return (api.client().user ?? (await site.hooks.whoami(api.client()))).name.replace(/^@/, "");
  const name = /^\/@([\w.]+)/.exec(pathOf(text))?.[1] ?? /^@?([\w.]{1,30})$/.exec(text)?.[1];
  return name?.toLowerCase() ?? usage(`'${text}' names no person`, ["Give the name (`@openai`), or the address of the profile (`https://www.threads.com/@openai`)"]);
}
/** Threads finds somebody you blocked by the number only, and the list of the blocked ones holds it. */
async function blockedPerson(username: string): Promise<unknown> {
  for (let after: string | undefined | null = null; after !== undefined; ) {
    const { results } = await ask("people-blocked", { after, before: null, first: 50, last: null });
    const found = nodes(results).find((one) => str(one.username).toLowerCase() === username);
    if (found) return (await ask("person-id", { showLinkedIGStats: false, userID: str(found.pk) })).user;
    after = nextOf(results);
  }
  return undefined;
}
/** A person as the card shows them: name, bio, followers, and what is between them and the account. */
export async function loadPerson(given = ""): Promise<Dict> {
  const username = await nameRef(given);
  const user = (await ask("person-name", { username })).user ?? (await blockedPerson(username));
  return isDict(user) ? user : fail("NOT_FOUND", `nobody on Threads has the name @${username}`, [`Run \`${BIN} search people "<name>"\` to find somebody`]);
}
/** Ask something about a person by their number, at once when the number was found before. The own one is known without a request. */
export async function ofPerson<Answer>(given: string, use: (id: string) => Promise<Answer>): Promise<{ id: string; name: string; answer: Answer }> {
  const name = await nameRef(given);
  if (given.trim() === "me") {
    const id = await myId(api.client());
    return { id, name, answer: await use(id) };
  }
  const { key, answer } = await guessing(site, `person ${name}`, async () => str((await loadPerson(name)).pk), use);
  return { id: key, name, answer };
}
export const isMine = async (post: Dict): Promise<boolean> => str(dict(post.user).pk) === (await myId(api.client()));
