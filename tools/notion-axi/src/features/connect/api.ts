import { defineApi, form, rest } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official, tool } from "../../ways.ts";

export const operations = {
  "connect-page": internal("getUserAnalyticsSettings", { write: false, requires: ["user_id:string"], summary: "whether the page session still works" }),
  "rest-connect": official("GET", "/v1/users/me", { summary: "whose the token of the official API is" }),
  "mcp-connect": tool("get-self", { write: false, summary: "whose the connection to the MCP server is" }),
  "connect-tokens": internal("listPersonalAccessTokensBySpace", { write: false, summary: "when the token of the official API ends" }),
  // The two steps of the OAuth grant that this tool sends itself; the person's part between them is on Notion's page.
  "connect-register": rest("POST", "/register", { host: "mcp", auth: true, tokens: false, write: true, requires: ["client_id:string"], summary: "make this tool known to the MCP server" }),
  "connect-trade": form("POST", "/token", { host: "mcp", auth: true, tokens: false, summary: "the code of a grant for its tokens" }),
};

export const api = defineApi(site, operations);
