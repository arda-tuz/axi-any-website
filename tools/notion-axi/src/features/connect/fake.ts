import type { Fake } from "axi-site-kit/testing";

type Json = Record<string, any>;
export interface ConnectDesk {
  /** The workspace both official connections belong to. */
  workspace: { id: string; name: string };
  /** What the MCP server gives for a code; nothing: it refuses the code. */
  access: string | undefined;
}

/** The two official ways of one workspace; a grant is traded once its code is `good-code`. */
export default function install(fake: Fake): ConnectDesk {
  const state: ConnectDesk = { workspace: { id: "0e0e18de-293e-4f2a-8292-b63833aea3a4", name: "Workshop" }, access: undefined };
  fake.handle("rest-connect", (_, fixture) => {
    const body = structuredClone(fixture.response.body) as Json;
    Object.assign(body.bot, { workspace_id: state.workspace.id, workspace_name: state.workspace.name });
    return { body };
  });
  fake.handle("mcp-connect", () => {
    const structuredContent = { workspace: state.workspace, user: { type: "person", id: "0e0e70ff-6bc8-48e0-8cd0-6c882077435f", name: "Sample Reader", email: "reader@example.com" } };
    return { body: { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent } } };
  });
  fake.handle("connect-trade", ({ body }, fixture) => ((body as Json).code === "good-code" && state.access ? { body: { ...(fixture.response.body as Json), access_token: state.access } } : { status: 400, body: { error: "invalid_grant", error_description: "Invalid code" }, unchecked: true }));
  return state;
}
