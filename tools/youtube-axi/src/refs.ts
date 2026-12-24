import { dict, fail, isAxiError, str, usage, type PositionalSpec } from "axi-site-kit";
import { api, ask } from "./api.ts";
import { all, first } from "./items.ts";
import { site } from "./site.ts";

/** What a caller names, as YouTube needs it: the id that the lists print, or the address from the page. */
export const VIDEO: PositionalSpec = { name: "video", desc: "A video: the `id` of the lists, or its address (watch, youtu.be, shorts, live)", required: true };
export const CHANNEL: PositionalSpec = { name: "channel", desc: "A channel: `@name`, its id (`UC...`), its address, or `me`", required: true };
export const PLAYLIST: PositionalSpec = { name: "playlist", desc: "A playlist: the `id` of the lists, or its address; `watch-later` and `liked` are the account's own", required: true };

/** YouTube says "Requested entity was not found." of everything that is missing, or "invalid argument" of an id that can be none. This names it. */
export const notThere = (say: () => never) => (error: unknown): never => {
  if (isAxiError(error) && (error.code === "NOT_FOUND" || /contains an invalid argument/.test(error.message))) return say();
  throw error;
};

const address = (given: string): URL | undefined => {
  const text = given.trim();
  if (!/^(https?:\/\/)?([\w-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com)([/?#]|$)/i.test(text)) return undefined;
  return new URL(/^https?:/i.test(text) ? text : `https://${text}`);
};
const isVideo = (text: string): boolean => /^[\w-]{11}$/.test(text);

export function videoRef(given = ""): string {
  const url = address(given);
  const id = url ? (url.searchParams.get("v") ?? /^\/(?:shorts\/|live\/|embed\/|v\/)?([\w-]{11})(?:\/|$)/.exec(url.pathname)?.[1] ?? "") : given.trim();
  if (isPost(given)) usage("that is a post of a channel, not a video", [`Read it: \`${site.bin} post view ${POST_ID.exec(given)?.[1]}\``]);
  return isVideo(id) ? id : usage(`'${given}' names no video`, ["Give the 11 signs that the lists print as `id`, or the address of the video", `Look for it: \`${site.bin} search all "<words>" --type video\``]);
}
const POST_ID = /(?:^|\/post\/|[?&]lb=)(Ug[kwxyz][\w-]{30,40})(?:$|[/?&#])/;
export const postRef = (given = ""): string => POST_ID.exec(given.trim())?.[1] ?? usage(`'${given}' names no post`, [`Give the \`id\` that \`${site.bin} channel posts <channel>\` prints, or the address of the post`]);
export const isPost = (given = ""): boolean => POST_ID.test(given.trim());
/** The comment that an address points at: `&lc=...`. */
export const commentIn = (given = ""): string => address(given)?.searchParams.get("lc") ?? "";

/** Where an address begins to play: `t=90`, `t=1m30s`. */
export function startOf(given = ""): number | undefined {
  const text = address(given)?.searchParams.get("t") ?? "";
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(text);
  return text && parts ? Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0) : undefined;
}

export function playlistRef(given = ""): string {
  const text = address(given)?.searchParams.get("list") ?? given.trim();
  const own = { "watch-later": "WL", later: "WL", wl: "WL", liked: "LL", ll: "LL" }[text.toLowerCase()];
  if (own) return own;
  const id = text.replace(/^VL/, "");
  return /^(PL|OL|UU|FL|RD|LL|TL|EC)[\w-]*$/.test(id) ? id : usage(`'${given}' names no playlist`, ["Give the `id` that the lists print (`PL...`), the address, `watch-later` or `liked`", `Your own: \`${site.bin} playlist list\``]);
}

/** A channel's number (`UC...`). A name takes one request, whose answer is kept for a day. */
export async function channelRef(given = ""): Promise<string> {
  const text = given.trim();
  if (text === "me") return str([...all(await api.call("account-menu"), "browseEndpoint")].map((one) => str(one.browseId)).find((one) => one.startsWith("UC"))) || usage("your account has no channel");
  const url = address(text);
  const direct = /^(?:\/channel\/)?(UC[\w-]{22})(?:\/|$)/.exec(url ? url.pathname : text)?.[1];
  if (direct) return direct;
  const path = url ? decodeURIComponent(url.pathname) : /^@?[\p{L}\p{N}._·-]{3,}$/u.test(text) ? `/@${text.replace(/^@/, "")}` : "";
  const name = /^\/(?:@[^/]+|c\/[^/]+|user\/[^/]+)/.exec(path)?.[0];
  if (!name) return usage(`'${given}' names no channel`, ["Give `@name`, the id (`UC...`) or the address of the channel", `Look for it: \`${site.bin} search all "<words>" --type channel\``]);
  const none = (): never => fail("NOT_FOUND", `YouTube knows no channel '${name.slice(1)}'`, [`Look for it: \`${site.bin} search all "${name.replace(/^\/(@|c\/|user\/)/, "")}" --type channel\``]);
  const { endpoint } = await ask("resolve", { url: `${site.origin}${encodeURI(name)}` }).catch(notThere(none));
  const id = str(first(endpoint, "browseEndpoint")?.browseId) || str(dict(dict(endpoint).browseEndpoint).browseId);
  return id.startsWith("UC") ? id : none();
}
