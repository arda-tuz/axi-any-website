import { at, defineSite, dict, isDict, list, savedDefault, str, type ResponseView, type SiteClient, type Surface } from "axi-site-kit";
import { connectHelp, mcpToken, restToken } from "./connections.ts";
import { plainly } from "./refusals.ts";
import { VERSION } from "./version.ts";

/**
 * Notion has three ways into one account, and this tool uses all of them:
 * - the page's own API (`app.notion.com/api/v3`), with the session cookie: everything a person can do on the page;
 * - the official REST API (`api.notion.com`), with the token of the `ntn` command line tool;
 * - the official MCP server (`mcp.notion.com`), with an OAuth grant of this tool.
 * A command takes the way that needs the fewest requests; the official ones come first where they are equal.
 */

/** The text of a refusal, wherever this way in puts it. */
function refusal(response: ResponseView): { code: string; message: string } | undefined {
  const body = response.json;
  if (!isDict(body)) return undefined;
  // MCP: a tool that refuses answers 200 with `isError`; the reason is JSON or a sentence in its text. A broken call is a JSON-RPC error. A task that failed names its error the same way, and is an answer.
  if (body.object !== "async_task" && isDict(body.error) && typeof body.error.message === "string") return { code: str(body.error.code), message: body.error.message };
  const result = dict(body.result);
  if (result.isError === true) {
    const text = str(at(list(result.content)[0], "text"));
    try {
      const said = dict(JSON.parse(text));
      const inner = dict(said.body);
      return { code: str(said.code, str(said.name, str(inner.code))), message: str(said.message, str(inner.message, text)) };
    } catch {
      return { code: "", message: text };
    }
  }
  // REST
  if (body.object === "error") return { code: str(body.code), message: str(body.message) };
  // The page's API
  if (typeof body.errorId === "string") {
    const said = str(at(body, "clientData.message"), str(body.debugMessage, str(body.message)));
    return { code: str(at(body, "clientData.type"), str(body.name)), message: said };
  }
  return undefined;
}

function kindOf(code: string, message: string, status: number): "forbidden" | "not_found" | "rate_limited" | "refused" {
  if (status === 429 || /rate_?limit/i.test(code)) return "rate_limited";
  if (/not_found/i.test(code) || /^could not find|does not exist|not found/i.test(message)) return "not_found";
  if (/restricted|unauthor|forbidden|plan_required|permission/i.test(code) || status === 403) return "forbidden";
  return "refused";
}

/** Before it deletes a workspace or an account, Notion asks the person to prove again who they are. */
const VERIFY_HELP = ["Notion wants the person to confirm this one with a code or password: they do it at https://app.notion.com/?target=settings (a workspace: General, Delete workspace) or https://app.notion.com/?target=profile (the account)", "The command works for a while after such a confirmation"];

/** What the tool depends on: the tools of the MCP server by name, and the version of the page's client. */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const [html, tools] = await Promise.all([client.call("page-home").then(String), client.call("mcp-tools", { body: {} })]);
  const version = /data-notion-version="([^"]+)"/.exec(html)?.[1];
  return { bundles: { client: version ?? "unknown" }, endpoints: Object.fromEntries(["tools/list", "tools/call", "resources/list", "resources/read", ...list(at(tools, "result.tools")).map((tool) => str(at(tool, "name")))].map((name) => [name, []])), markers: { "the start page names its client version": version !== undefined } };
}

export const site = defineSite({
  id: "notion",
  name: "Notion",
  bin: "notion-axi",
  version: VERSION,
  description: "One tool for all of Notion: pages, databases, search, comments, files, sharing, history, calendar, agents and settings, over its official API, its MCP server and the page's own API, with browser steps for the rest",
  origin: "https://app.notion.com",
  hosts: {
    api: { origin: "https://api.notion.com" },
    mcp: { origin: "https://mcp.notion.com" },
    // Files for the MCP server go to the same machine, but with a ticket of their own for each file in place of the token.
    uploads: { origin: "https://api.notion.com" },
    // Notion's own store of uploaded files; it wants the session's `file_token`.
    files: { origin: "https://file.notion.com", cookies: true },
    // Where the official API's addresses of files, and of packed skills, point.
    store: { origin: "https://prod-files-secure.s3.us-west-2.amazonaws.com" },
    packs: { origin: "https://s3.us-west-2.amazonaws.com" },
    // Where the page puts a file before it is imported: every upload address names its own host, and carries its own signature.
    storage: { origin: "https://amazonaws.com", spaces: true },
  },
  session: {
    requiredCookies: ["token_v2"],
    tokens: {
      // Notion keeps each workspace in one of several cells, and only a request that names the workspace is sent to the right one: without
      // this about half of the reads come back without the record they asked for. "none" is for the first read of the workspaces themselves.
      space: { send: { header: "x-notion-space-id" }, refresh: { from: "program", value: async ({ site: own }) => savedDefault(own, "workspace")?.value ?? "none" }, ttlSeconds: 1 },
      rest: { send: { header: "authorization", prefix: "Bearer " }, hosts: ["api"], refresh: { from: "program", value: restToken } },
      mcp: { send: { header: "authorization", prefix: "Bearer " }, hosts: ["mcp"], refresh: { from: "program", value: mcpToken }, ttlSeconds: 1 },
    },
  },
  without: ["auth login"],
  hooks: {
    whoami: async (client) => {
      const me = dict(await client.call("me"));
      return { name: str(me.user_name, str(me.user_email, "unknown")), id: str(me.user_id) };
    },
    signedOut: (response) => !/^(rest|mcp)-/.test(response.operation) && (response.location?.pathname === "/login" || str(at(response.json, "name")) === "UnauthorizedError"),
    tokenRejected: (response) => (response.status !== 401 ? undefined : response.operation.startsWith("rest-") ? "rest" : response.operation.startsWith("mcp-") ? "mcp" : undefined),
    errorOf: (response) => {
      const said = refusal(response);
      if (!said || (response.status === 401 && !/^(rest|mcp)-/.test(response.operation))) return undefined;
      // The page's own API was left out above, so a 401 here is one of the two official connections.
      const plain = plainly(said.message);
      if (plain) return { ...plain, kind: "refused" };
      return { ...(response.status === 401 ? { help: connectHelp(response.operation.startsWith("rest-") ? "rest" : "mcp") } : said.code === "no_temporary_verification" ? { help: VERIFY_HELP } : {}), kind: response.status === 401 ? "auth" : kindOf(said.code, said.message, response.status), message: said.code && !said.message.includes(said.code) ? `${said.message} (${said.code})` : said.message };
    },
    notFoundHelp: () => ["Run `notion-axi search \"<words>\"` to find it by its words", "Every command takes an id, a Notion link or an exact title", "In the trash? `notion-axi trash` lists what was deleted"],
    // A page named by its id: the title, when an answer of this tool had it; only a dry run asks for it, a write is not made to wait.
    describeTarget: async (target, { dryRun }) => {
      const [, what = "", id = ""] = /^(\w[\w ]*) https:\/\/app\.notion\.com\/p\/([0-9a-f]{32})$/.exec(target) ?? [];
      if (!id) return target;
      const { titleKept } = await import("./features/page/names.ts");
      const title = titleKept(id) ?? (dryRun ? await (await import("./records.ts")).readRecord("block", id).then((one) => one && import("./records.ts").then(({ titleOf }) => titleOf(one))) : undefined);
      return title ? target.replace(`${what} `, `${what} '${title}' `) : target;
    },
    discoverSurface,
  },
});
