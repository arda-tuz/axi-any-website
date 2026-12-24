import type { Fake } from "axi-site-kit/testing";

type Json = any;

export const id = (n: number): string => `0e0e5555-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
export const CHAT = id(1);
export const AGENT = id(3);
export const SESSION = id(5);

export interface Ai {
  sent: Array<{ to: string; body: Json }>;
}

/** Two chats, one agent and one session; what is sent is kept for the tests. */
export default function install(fake: Fake): Ai {
  const world: Ai = { sent: [] };
  for (const to of ["ai-ask", "ai-unshare", "ai-seen", "ai-unseen", "ai-all-seen", "ai-from-template", "ai-duplicate", "rest-agent-update", "rest-agent-limit", "rest-agent-delete", "rest-agent-batch", "rest-session-send", "rest-session-cancel"]) fake.handle(to, ({ body }) => void world.sent.push({ to, body }));
  fake.handle("transact", ({ body }) => void world.sent.push({ to: "transact", body: (body as Json).transactions[0].operations }));
  fake.handle("mcp-users", () => {
    const said = { results: [], has_more: false };
    return { body: { result: { content: [{ type: "text", text: JSON.stringify(said) }], structuredContent: said }, jsonrpc: "2.0", id: 1 }, unchecked: true };
  });
  fake.handle("records", ({ body }) => {
    const map: Json = { __version__: 3 };
    for (const { pointer } of (body as Json).requests) (map[pointer.table] ??= {})[pointer.id] = { spaceId: "s", value: { role: "editor", value: { id: pointer.id, data: { title: "Plan", icon: "🧭", user_set_icon: true } } } };
    return { body: { recordMap: map }, unchecked: true };
  });
  return world;
}
