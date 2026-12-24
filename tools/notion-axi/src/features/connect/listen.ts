import { createServer } from "node:http";
import { join } from "node:path";
import { at, SiteClient, str, writeJsonAtomic } from "axi-site-kit";
import { site } from "../../site.ts";
import { toolAnswer } from "../../tools.ts";
import { operations } from "./api.ts";

/**
 * Waits for the browser to come back from Notion with the code of the OAuth grant, trades it for the tokens and ends.
 * `connect mcp` starts it as a process of its own, so that the command can print the address and end.
 * What it needs comes in the environment, because every user of the machine can read the arguments of a process.
 * Which workspace it is for is chosen on Notion's page, so the grant is asked whose it is before it is stored under that name.
 */
const { folder, port, state, verifier, client_id } = JSON.parse(process.env.NOTION_AXI_GRANT as string) as Record<string, string>;
const redirect = `http://127.0.0.1:${port}/callback`;
const end = (code: number): void => void setTimeout(() => process.exit(code), 200);
const escaped = (text: string): string => text.replace(/[&<>]/g, (sign) => `&#${sign.charCodeAt(0)};`);

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", redirect);
  const say = (status: number, text: string): void => void response.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>${site.bin}</title><h1>${escaped(text)}</h1>`);
  if (url.pathname !== "/callback") return say(404, "Nothing here");
  if (url.searchParams.get("state") !== state) return say(400, "This answer belongs to another request");
  const code = url.searchParams.get("code");
  if (!code) {
    say(400, "Notion gave no access");
    return end(1);
  }
  try {
    const given = (await SiteClient.withSession(site, operations, { via: "import" }).call("connect-trade", { body: { grant_type: "authorization_code", code, redirect_uri: redirect, client_id: client_id as string, code_verifier: verifier as string, resource: `${site.hosts?.mcp?.origin}/mcp` } })) as { access_token?: string; refresh_token?: string; expires_in?: number };
    if (!given.access_token) throw new Error("no token in the answer");
    const whose = toolAnswer(await SiteClient.withSession(site, operations, { via: "import", tokens: { mcp: given.access_token } }).call("mcp-connect", { body: {} }));
    const workspace = str(at(whose, "workspace.id"));
    writeJsonAtomic(join(folder as string, workspace ? `mcp-${workspace}.json` : "mcp.json"), { client_id, access_token: given.access_token, refresh_token: given.refresh_token, expires_at: Date.now() + (given.expires_in ?? 3600) * 1000 });
    say(200, `${site.bin} is connected to ${str(at(whose, "workspace.name"), "the workspace")}. This tab can be closed.`);
    end(0);
  } catch (error) {
    say(502, `Notion did not give the connection: ${error instanceof Error ? error.message : String(error)}. Run the command again.`);
    end(1);
  }
});
server.on("error", () => process.exit(1));
server.listen(Number(port), "127.0.0.1", () => process.send?.("ready"));
setTimeout(() => process.exit(1), 600_000);
