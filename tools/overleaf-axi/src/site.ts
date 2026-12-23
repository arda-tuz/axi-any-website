import { defineSite, dict, isDict, mapLimit, str, type ResponseView, type SiteClient, type Surface } from "axi-site-kit";
import { VERSION } from "./version.ts";

/**
 * Everything that is true of Overleaf as a whole: the cookie that makes a session, the token that goes with every request, how the site says
 * "signed out" and "refused", the hosts it is spread over. What is true of one feature lives in `src/features/<group>/`.
 */

/** The pages whose program files hold the site's addresses: the list of projects and the settings. The editor's files are named by the runtime file. */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const surface: Surface = { bundles: {}, endpoints: {}, markers: {} };
  const html = String(await client.call("page-projects"));
  const files = new Set([...html.matchAll(/\/js\/((?:pages\/)?[\w-]+-[0-9a-f]{20}\.js)/g)].map((match) => match[1] as string));
  const runtime = [...files].find((file) => file.startsWith("runtime-"));
  surface.markers["the list of projects names the runtime file"] = runtime !== undefined;
  const read = async (file: string): Promise<string> => String(file.startsWith("pages/") ? await client.call("asset-page", { path: { file: file.slice(6) } }) : await client.call("asset-part", { path: { file } }));
  if (runtime) {
    // The table of the parts that are loaded later: number or name of a part, and the hash of its file.
    const code = await read(runtime);
    const [names = {}, hashes = {}] = [...code.slice(code.indexOf('=>"js/"')).matchAll(/\{((?:\d+:"[^"]+",?)+)\}/g)].slice(0, 2).map((match) => Object.fromEntries([...(match[1] as string).matchAll(/(\d+):"([^"]+)"/g)].map(([, key, value]) => [key as string, value as string])));
    for (const [key, hash] of Object.entries(hashes)) if (!/-json$|theme|pyodide|hunspell|pdf/.test(`${names[key]}`)) files.add(`${names[key] ?? key}-${hash}.js`);
  }
  await mapLimit([...files], 12, async (file) => {
    const code = await read(file);
    if (/^(?:pages\/|runtime-)/.test(file)) surface.bundles[file.replace(/-[0-9a-f]{20}\.js$/, "")] = file;
    for (const [, path] of code.matchAll(/["`](\/(?:project|user|tag|library|system|notifications|spelling|learn|api)\b[^"`\s?]{0,140})/gi)) surface.endpoints[(path as string).replace(/\$\{[^}]*\}?/g, "{}")] = [];
  });
  return surface;
}

/** Some refusals are a word of the program; here is what it means. */
const MEANS: Record<string, string> = { invalid_email: "that is no e-mail address" };
/** Overleaf's own words for a refusal: plain text, `{message}`, `{error}` or `{errorReason}`, by request. */
function reason(response: ResponseView): string {
  const answer = response.json;
  if (isDict(answer)) {
    const message = answer.message;
    const said = str(isDict(message) ? message.text : message) || str(answer.error) || str(answer.errorReason) || str(answer.code);
    return MEANS[said] ?? said;
  }
  if (typeof answer === "string") return answer;
  return response.contentType.includes("html") ? "" : response.text.trim().slice(0, 300);
}

const BIN = "overleaf-axi";
/** Where the name of a thing is found, by the first word of the request that did not find it. */
const FIND: Record<string, string[]> = {
  tag: [`The tags: \`${BIN} tags\``],
  comment: [`The comments: \`${BIN} review list <project>\``],
  chat: [`The messages: \`${BIN} chat list <project>\``],
  history: [`The versions: \`${BIN} history list <project>\``],
  label: [`The labels: \`${BIN} history labels <project>\``],
  library: [`The library: \`${BIN} library list\``],
  learn: [`Search the help: \`${BIN} learn search "<words>"\``],
  docs: [`Search the help: \`${BIN} learn search "<words>"\``],
  gallery: [`Find a template: \`${BIN} templates search "<words>"\`, a tag: \`${BIN} templates tags --search "<words>"\``],
  template: [`Find a template: \`${BIN} templates search "<words>"\``],
};

export const site = defineSite({
  id: "overleaf",
  name: "Overleaf",
  bin: BIN,
  version: VERSION,
  // The owner signs in and out in the browser; the tool takes the session from there.
  without: ["auth login", "auth logout"],
  description: "Work on the owner's Overleaf projects: files, text, compiling, comments, history, sharing, over the HTTP requests of the site's own page",
  origin: "https://www.overleaf.com",
  hosts: {
    assets: { origin: "https://cdn.overleaf.com" },
    // What a compile made: the PDF, the log and the other files, under an address that nobody can guess.
    compiles: { origin: "https://compiles.overleafusercontent.com" },
    // Algolia, who searches the template gallery and the help for Overleaf's own pages. Requests there carry no cookie.
    search: { origin: "https://sk53gl4jly-dsn.algolia.net" },
    // The help on the editor itself moved here; its pages answer as Markdown under the same address with `.md`.
    docs: { origin: "https://docs.overleaf.com" },
  },
  session: {
    requiredCookies: ["overleaf_session2"],
    tokens: { csrf: { send: { header: "x-csrf-token" }, refresh: { from: "page", path: "/project", pattern: /name="ol-csrfToken" content="([^"]+)"/ } } },
  },
  http: { headers: { accept: "application/json" } },
  hooks: {
    whoami: async (client) => {
      const me = dict(await client.call("me"));
      return { name: str(me.email, "unknown"), id: str(me.id) };
    },
    // A page goes to the sign-in, a data request says 401.
    signedOut: (response) => response.location?.pathname === "/login" || (response.status === 401 && response.operation !== "download"),
    tokenRejected: (response) => (response.status === 403 && response.contentType.startsWith("text/plain") && response.text.trim() === "Forbidden" ? "csrf" : undefined),
    errorOf: (response) => {
      // `learn read` goes on at the address in these words.
      if (response.status >= 300 && response.status < 400 && response.location?.origin === "https://docs.overleaf.com") return { kind: "refused", message: `the page has moved to ${response.location.href}` };
      if (response.status < 400) return undefined;
      const said = reason(response);
      // An id that is no id is answered with 404 and the words of a checking library.
      if (response.status === 404) return { kind: "not_found", message: said && !/^(Validation error|Not Found)/i.test(said) ? said : "Overleaf has nothing there, or this account may not see it" };
      if (response.status === 429) return { kind: "rate_limited", message: said || "Overleaf asked for a pause" };
      if (response.status === 403) return { kind: "forbidden", message: said && !/^(Forbidden|restricted)$/i.test(said) ? said : "this account may not do that in this project" };
      return { kind: "refused", message: said || `no reason given (HTTP ${response.status})` };
    },
    notFoundHelp: ({ operation }) => FIND[operation.split("-")[0] as string] ?? [`The projects of the account: \`${BIN} projects list --view all\``, `The files of one: \`${BIN} files tree <project>\``],
    discoverSurface,
  },
});
