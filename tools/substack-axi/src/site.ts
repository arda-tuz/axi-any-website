import { defineSite, dict, dicts, fail, isDict, mapLimit, str, type ResponseView, type SiteClient, type Surface } from "axi-site-kit";
import { VERSION } from "./version.ts";

/**
 * Everything that is true of Substack as a whole: the cookie that makes a session, how the site says "signed out" and
 * "refused", the hosts it is spread over. What is true of one feature lives in `src/features/<group>/`.
 */

/** The reader's program: the start page names its entry, the entry names the parts, and the parts name every endpoint. */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const html = String(await client.call("page-home"));
  const files = [...new Set([...html.matchAll(/\/bundle\/static\/js\/([\w.-]+\.js)/g)].map((match) => match[1] as string))];
  const surface: Surface = { bundles: {}, endpoints: {}, markers: { "the start page names its program files": files.length > 0 } };
  for (const file of files) surface.bundles[file.split(".")[0] as string] = file;
  const parts = new Set<string>();
  const read = (code: string): void => {
    for (const [, path] of code.matchAll(/["`](\/api\/v1\/[^"`\s?]{1,140})/g)) surface.endpoints[(path as string).replace(/\$\{[^}]*\}?/g, "{}").replace(/[/,;)]+$/, "")] = [];
  };
  await Promise.all(
    files.map(async (file) => {
      const code = String(await client.call("asset-main", { path: { file } }));
      read(code);
      // The table of the parts that are loaded later: number or name of a part, and the hash of its file.
      const at = code.indexOf('"static/js/async/"');
      if (at < 0) return;
      const [names = {}, hashes = {}] = [...code.slice(at, at + 40_000).matchAll(/\{((?:"?\w+"?:"[^"]+",?)+)\}/g)].slice(0, 2).map((match) => Object.fromEntries([...(match[1] as string).matchAll(/"?(\w+)"?:"([^"]+)"/g)].map(([, key, value]) => [key as string, value as string])));
      for (const [key, hash] of Object.entries(hashes)) if (!/dayjs|heic|pdf|mediabunny|dotlottie|Pintura/.test(`${names[key]}`)) parts.add(`${names[key] ?? key}.${hash}.js`);
    }),
  );
  await mapLimit([...parts], 8, async (file) => read(String(await client.call("asset-part", { path: { file } }))));
  surface.markers["the program names the parts it loads later"] = parts.size > 0;
  return surface;
}

const BIN = "substack-axi";

/** Where the id of a thing is found, by the first word of the request that did not find it. */
const FIND: Record<string, string[]> = {
  post: [`Find it: \`${BIN} search posts "<words>"\`, or \`${BIN} pub posts <publication>\``, "A post that was deleted or taken back is gone"],
  note: [`Find it: \`${BIN} feed\`, \`${BIN} people notes @<handle>\` or \`${BIN} post comments <post>\``, "A note or comment that was deleted is gone"],
  comment: [`Find it: \`${BIN} post comments <post>\``, "A comment that was deleted is gone"],
  person: [`Find somebody: \`${BIN} search people "<name>"\``],
  people: [`Find somebody: \`${BIN} search people "<name>"\``],
  publication: [`Find it: \`${BIN} search pubs "<name>"\``],
  pub: [`Find it: \`${BIN} search pubs "<name>"\``],
  chat: [`The chats you are in: \`${BIN} messages\`; the threads of one: \`${BIN} chat list <channel>\``],
  messages: [`Your conversations: \`${BIN} messages\``],
  draft: [`Your drafts: \`${BIN} drafts list\``, "A draft that was published or deleted is no draft any more"],
};
/** What a publication answers on its own host. */
const OF_A_HOST = ["post-slug", "publication-newest", "pub-archive", "pub-people", "post-comments"];
/**
 * A domain can outlive the publication: `latent.space` is another site today, which answers some of Substack's addresses with
 * numbers of its own. Two signs together: Substack's name is missing in the headers, and so is what only Substack gives.
 */
function left({ operation, status, headers, json }: ResponseView): void {
  if (!OF_A_HOST.includes(operation) || headers["x-served-by"] === "Substack") return;
  const posts = dicts(dict(json).posts);
  if (status !== 404 && !(posts.length && posts.every((post) => post.publication_id === undefined))) return;
  fail("NOT_FOUND", "Substack does not serve this address: there is no such page, or the publication has left Substack and took its domain along", [`Its older posts may still be there under its Substack name: \`${BIN} search pubs "<name>"\``, `A post by its words: \`${BIN} search posts "<words>"\``]);
}

export const site = defineSite({
  id: "substack",
  name: "Substack",
  bin: BIN,
  version: VERSION,
  // The owner signs in and out in the browser; the tool takes the session from there.
  without: ["auth login", "auth logout"],
  description: "Agent-facing CLI for Substack: read and change what the website shows, over the site's own HTTP API",
  origin: "https://substack.com",
  hosts: {
    // Every publication has a host of its own (importai.substack.com) or a domain of its own (www.interconnects.ai).
    publication: { origin: "https://substack.com", spaces: true, cookies: true },
    assets: { origin: "https://substackcdn.com" },
  },
  session: { requiredCookies: ["substack.sid"] },
  hooks: {
    whoami: async (client) => {
      const me = dict(await client.call("me"));
      return { name: str(me.handle) ? `@${str(me.handle)}` : str(me.name, "unknown"), id: str(me.id) };
    },
    errorOf: (response) => {
      left(response);
      if (response.status < 400) return undefined;
      const answer = isDict(response.json) ? response.json : {};
      const first = dict(dicts(answer.errors)[0]);
      const said = str(first.msg) || str(answer.error) || str(answer.message);
      // Cloudflare's own page in front of a few addresses: only a browser gets past it.
      if (response.status === 403 && /challenge-platform|Just a moment/.test(response.text)) return { kind: "forbidden", message: "Substack lets only a browser in here" };
      if (response.status === 401 || said === "Please sign in") return { kind: "auth", message: said || "not signed in" };
      if (response.status === 429) return { kind: "rate_limited", message: "Substack asked for a pause" };
      if (response.status === 402) return { kind: "forbidden", message: "only paid subscribers of this publication can see or do this" };
      // Substack answers an id that does not exist with 400 and names the part of the address that is wrong.
      if (response.status === 404 || (response.status === 400 && first.location === "params")) return { kind: "not_found", message: said && !["Invalid value", "Not found", "Not Found"].includes(said) ? said : `Substack has nothing under this name or id${first.value === undefined ? "" : ` (${str(first.value)})`}` };
      if (response.status === 403) return { kind: "forbidden", message: said && said !== "Forbidden" ? said : "Substack does not let this account do that, or takes it from its own page only" };
      const message = [str(first.param), said].filter(Boolean).join(": ");
      return fail("SUBSTACK_ERROR", `Substack refused ${response.operation}: ${message || `no reason given (HTTP ${response.status})`}`, [], { meta: { status: response.status } });
    },
    notFoundHelp: ({ operation }) => FIND[operation.split("-")[0] as string] ?? ["Take the id from the list that shows it"],
    discoverSurface,
  },
});

/** The signed-in account's number; the session knows it from the sign-in. */
export async function myId(client: SiteClient): Promise<string> {
  return client.user?.id ?? (await site.hooks.whoami(client)).id ?? fail("AUTH_REQUIRED", "Substack named no signed-in account");
}
