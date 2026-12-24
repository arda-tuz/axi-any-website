import type { Fake } from "axi-site-kit/testing";

/** A tool of the MCP server that refuses says so with HTTP 200; the page's API answers a wrong body with 400. */
export default function install(fake: Fake): void {
  fake.handle("mcp-raw", (request) => {
    const params = (request.body as { params: { name: string; arguments: Record<string, unknown> } }).params;
    if (params.name === "notion-get-self") return undefined;
    return { unchecked: true, body: { jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: JSON.stringify({ code: "object_not_found", message: `Could not find page with ID: none.` }) }] } } };
  });
}
