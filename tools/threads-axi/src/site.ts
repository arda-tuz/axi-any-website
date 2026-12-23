import { defineSite, dict, fail, isDict, loginHelp, reportDrift, str, type CallInput, type ResponseView, type SiteClient, type Surface } from "axi-site-kit";
import { crawl } from "./client-code.ts";
import { VERSION } from "./version.ts";

/** Addresses are declared by their depth, because a path value fills one part of an address. */
const partsOf = (path: string): Record<string, string> => Object.fromEntries(path.split("/").filter(Boolean).map((part, i) => [`p${i + 1}`, part]));
export const pageCall = (path: string): [operation: string, input: CallInput] => {
  const { pathname, search } = new URL(path, "https://www.threads.com");
  const query = Object.fromEntries(new URLSearchParams(search));
  // The @ of a name has to arrive as it is, which a path value does not.
  const [, name, tab] = /^\/@([^/]+)(?:\/([^/]+))?/.exec(pathname) ?? [];
  if (name) return tab ? ["page-profile-tab", { path: { name, tab } }] : ["page-profile", { path: { name } }];
  const parts = partsOf(pathname);
  const depth = Object.keys(parts).length;
  return [depth ? `page-${depth}` : "page-home", { path: parts, query }];
};
const assetCall = (path: string): [operation: string, input: CallInput] => {
  const parts = partsOf(path);
  return [`asset-${Object.keys(parts).length}`, { path: parts }];
};

/** The operations that the live client code names, each with its id: one that Threads rebuilt is missing under its old name. */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const { operations, files } = await crawl(async (path) => String(await client.call(...pageCall(path))), async (path) => String(await client.call(...assetCall(path))));
  const surface: Surface = { bundles: {}, endpoints: {}, markers: { "the pages name the program files": files > 100 } };
  for (const [name, { id, switches }] of Object.entries(operations)) surface.endpoints[`${id}/${name}`] = switches;
  return surface;
}

/** Is there anything in it? Threads can answer with data and an error about a part of it. */
const holds = (value: unknown): boolean => (Array.isArray(value) ? value.some(holds) : isDict(value) ? Object.values(value).some(holds) : value !== null && value !== undefined);
/** A request for data that Threads does not accept as the account's own is answered with the start page. The kit calls the page it takes a token from `page /`. */
const isPage = (response: ResponseView): boolean => !/^(?:page|asset)[- ]/.test(response.operation) && response.contentType.includes("html");
const VIEWER = /"viewer":\{"fbid":"\d+","id":"(\d+)"[^}]*?"username":"([^"]+)"/;

export const site = defineSite({
  id: "threads",
  name: "Threads",
  bin: "threads-axi",
  version: VERSION,
  // The owner signs in and out in the browser; the tool takes the session from there.
  without: ["auth login", "auth logout"],
  description: "Read and change what the owner's own Threads account shows, over the HTTP requests of the site's own page",
  origin: "https://www.threads.com",
  hosts: {
    assets: { origin: "https://static.cdninstagram.com" },
    // Pictures and videos: public files on many hosts of one name; this one stands for them where a test needs an address.
    media: { origin: "https://scontent.cdninstagram.com" },
  },
  session: {
    requiredCookies: ["sessionid", "ds_user_id", "csrftoken"],
    tokens: {
      csrf: { send: { header: "x-csrftoken" }, refresh: { from: "cookie", cookie: "csrftoken" } },
      dtsg: { send: { body: "fb_dtsg" }, refresh: { from: "page", path: "/", pattern: /\["DTSGInitialData",\[\],\{"token":"([^"]+)"/ } },
    },
  },
  http: { headers: { "x-ig-app-id": "238260118697367" } },
  hooks: {
    // The start page names the signed-in account in its own data.
    whoami: async (client) => {
      const viewer = VIEWER.exec(String(await client.call("page-home")));
      if (!viewer) fail("AUTH_REQUIRED", "the start page of Threads names no signed-in account", loginHelp(site));
      return { name: `@${viewer[2]}`, id: viewer[1] as string };
    },
    tokenRejected: (response) => (isPage(response) && response.status === 200 ? "dtsg" : undefined),
    // An ended session is sent to the start page; one whose fresh token did not help either is no session any more.
    signedOut: (response) => isPage(response),
    errorOf: (response) => {
      const answer = dict(response.json);
      if (Array.isArray(answer.errors) && answer.errors.length) {
        const first = dict(answer.errors[0]);
        const message = str(first.message);
        if (/document with ID \d+ was not found/.test(message)) reportDrift(site, `Threads rebuilt the operation behind ${response.operation}: its id is no longer known (\`npm run ids\` in the checkout takes the new ones over)`, { where: response.operation, expected: "a stored operation of this id", observed: { message }, httpStatus: response.status });
        if (!holds(answer.data) || first.severity === "CRITICAL") return { kind: "refused", message: str(first.description) || message || "the request failed" };
      }
      return undefined;
    },
    discoverSurface,
    probes: [{ operation: "page-home", note: "who is signed in" }],
  },
});

/** The number of the signed-in account. */
export async function myId(client: SiteClient): Promise<string> {
  return client.user?.id ?? (await site.hooks.whoami(client)).id ?? fail("AUTH_REQUIRED", "Threads named no signed-in account", loginHelp(site));
}
