import { createHash } from "node:crypto";
import { defineSite, dict, dicts, fail, isDict, loginHelp, str, type Dict, type SiteClient, type Surface } from "axi-site-kit";
import { commentsOf } from "./packed.ts";
import { VERSION } from "./version.ts";

export const ORIGIN = "https://www.youtube.com";

/** How the page signs a request with a cookie of the account: the time, and a hash of time, cookie and origin. */
const signed = (cookie: string): string => {
  const now = Math.floor(Date.now() / 1000);
  return `${now}_${createHash("sha1").update(`${now} ${cookie} ${ORIGIN}`).digest("hex")}`;
};

/** A video that has stood there since the first day of YouTube. */
const OLDEST = "jNQXAC9IVRw";
/** The page's program names few requests; the screens themselves name the ones their buttons send. */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const answer = async (id: string, body: Dict): Promise<string> => JSON.stringify(await client.call(id, { body }));
  const [home, ...screens] = await Promise.all([
    client.call("page-home").then(String),
    answer("next", { videoId: OLDEST }),
    answer("next", { continuation: commentsOf(OLDEST, false) }),
    answer("browse", { browseId: "FEplaylist_aggregation" }),
  ]);
  const program = /\/s\/_\/ytmainappweb\/_\/js\/([^"]+)/.exec(home)?.[1];
  const names = [home, ...screens].flatMap((text) => [...text.matchAll(/"apiUrl":"(\/youtubei\/v1\/[\w/]+)"/g)].map(([, name]) => name as string));
  return {
    bundles: program ? { program } : {},
    endpoints: Object.fromEntries([...new Set(names)].sort().map((name) => [name, []])),
    markers: { "the start page names its program": program !== undefined, "the start page says which account of the browser it shows": /"SESSION_INDEX":"\d+"/.test(home) },
  };
}

export const site = defineSite({
  id: "youtube",
  name: "YouTube",
  bin: "youtube-axi",
  version: VERSION,
  // The owner signs in and out in the browser; the tool takes the session from there.
  without: ["auth login", "auth logout"],
  description: "Read and change what the owner's own YouTube account shows, over the HTTP requests of the site's own page",
  origin: ORIGIN,
  hosts: { images: { origin: "https://i.ytimg.com" }, suggestions: { origin: "https://suggestqueries-clients6.youtube.com" } },
  session: {
    requiredCookies: ["SAPISID", "SID", "HSID", "SSID", "APISID"],
    tokens: {
      sapisid: { send: { header: "authorization", prefix: "SAPISIDHASH " }, refresh: { from: "cookie", cookie: "SAPISID", make: signed } },
      // A browser can be signed in to several Google accounts: this is the number of the one that YouTube shows.
      account: { send: { header: "x-goog-authuser" }, refresh: { from: "page", path: "/", pattern: /"SESSION_INDEX":"(\d+)"/ } },
    },
  },
  http: { headers: { "x-origin": ORIGIN, origin: ORIGIN } },
  hooks: {
    whoami: async (client) => {
      const menu = JSON.stringify(await client.call("account-menu"));
      const name = /"accountName":\{"(?:simpleText":|runs":\[\{"text":)"((?:[^"\\]|\\.)*)"/.exec(menu)?.[1];
      if (name === undefined) fail("AUTH_REQUIRED", "YouTube names no signed-in account", loginHelp(site));
      return { name: JSON.parse(`"${name}"`) as string, id: /"channelHandle":\{"(?:simpleText":|runs":\[\{"text":)"([^"]*)"/.exec(menu)?.[1] ?? "" };
    },
    // YouTube answers a visitor whose session has ended with status 200 and a poorer answer: "no subtitles", "reload the page".
    signedOut: ({ json, text, contentType }) =>
      isDict(json)
        ? dicts(dict(json.responseContext).serviceTrackingParams).some((one) => dicts(one.params).some((param) => param.key === "logged_in" && param.value === "0"))
        : contentType.includes("html") && /"LOGGED_IN":false/.test(text),
    errorOf: (response) => {
      const error = isDict(response.json) ? response.json.error : undefined;
      if (!isDict(error)) return undefined;
      // A fault of the site itself says nothing about a change that was asked for: the kit reports it with its status.
      if (Number(error.code) >= 500) return undefined;
      const message = str(error.message);
      const status = str(error.status);
      if (status === "UNAUTHENTICATED") return { kind: "auth", message };
      if (status === "NOT_FOUND") return { kind: "not_found", message };
      if (status === "PERMISSION_DENIED") return { kind: "forbidden", message };
      return { kind: "refused", message: message || str(dict(error).code) };
    },
    discoverSurface,
  },
});
