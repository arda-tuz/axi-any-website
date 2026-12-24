import { rest, rpc, type Dict, type Operation } from "axi-site-kit";

/** The version of the official API this tool speaks. */
const REST_HEADERS = { "notion-version": "2026-12-01" };
type RestOptions = Parameters<typeof rest>[2];
type Options = Omit<NonNullable<RestOptions>, "host" | "fixed" | "discriminator">;

/** One endpoint of the official API: `official("GET", "/v1/pages/{id}")`. Its operation id starts with `rest-`. */
export const official = (method: Operation["method"], path: string, options: Options = {}): Operation => unnamed(rest(method, path, { ...options, host: "api", fixed: { headers: REST_HEADERS } }));

/** One tool of the MCP server: `tool("search", { write: false })`. Its operation id starts with `mcp-`; read its answer with `toolAnswer`. */
export const tool = (name: string, options: Options & { write: boolean }): Operation =>
  rpc("/mcp", "tools/call", {
    ...options,
    host: "mcp",
    paramsKey: "params.arguments",
    surfaceKey: `notion-${name}`,
    fixed: { body: { jsonrpc: "2.0", id: 1, params: { name: `notion-${name}` } } as Dict, headers: { accept: "application/json, text/event-stream" } },
    discriminator: { in: "body", key: "params.name", value: `notion-${name}` },
  });

/** One endpoint of the page's own API: `internal("getSpaces", { write: false })`. Its operation id starts with neither prefix. */
export const internal = (name: string, options: Options & { write: boolean }): Operation => unnamed(rest("POST", `/api/v3/${name}`, options));

/** The page's code is 115 MB in hundreds of files, and the official API is in none of them: `discover` compares the tools of the MCP server only. */
function unnamed({ surfaceKey: _, ...operation }: Operation): Operation {
  return operation;
}
