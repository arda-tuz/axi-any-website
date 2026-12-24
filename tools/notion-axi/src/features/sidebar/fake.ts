import type { Fake } from "axi-site-kit/testing";
import { asked, says } from "../search/fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

export interface SidebarWorld {
  tabs: Json[];
}

const SECTIONS = ["favorites", "teamspaces", "teamspace", "shared", "private", "agents", "chats", "recents", "meetings_today", "myMeetings", "database_view"];

/** Two tabs. A change replaces them all; a new one gets an id, and a section nobody knows is refused with its place. */
export default function install(fake: Fake): SidebarWorld {
  const state: SidebarWorld = {
    tabs: [
      { id: "default-home", name: "Home", icon: "home", isIconOutlined: true, shortcuts: ["new_page", "library", { type: "chat_dashboard", id: "home-chat-dashboard" }], sections: ["recents", "favorites", "private"] },
      { id: "default-chats", name: "Chat", icon: "chat", isIconOutlined: true, shortcuts: ["new_chat"], sections: [{ type: "chats", itemLimit: 50 }] },
    ],
  };
  const config = (): Json => ({ config: { version: 1, tabs: state.tabs } });
  fake.handle("mcp-sidebar", () => says({ ...config(), shortcutCatalog: [{ id: "library", description: "Open the Library. Everything is in it.", examples: ["library"] }], sectionCatalog: SECTIONS.map((id) => ({ id, description: `The ${id}.`, examples: [] })) }));
  fake.handle("mcp-sidebar-set", ({ body }) => {
    const tabs = asked(body).tabs as Json[];
    const wrong = tabs.flatMap((tab, i) => tab.sections.map((one: any) => one.type ?? one).filter((one: string) => !SECTIONS.includes(one)).map((one: string) => `tabs[${i}].sections: unknown section ${one}`));
    if (wrong.length) return { body: { jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: JSON.stringify({ name: "APIResponseError", code: "validation_error", status: 400, message: wrong[0] }) }] } }, unchecked: true };
    state.tabs = tabs.map((tab, i) => ({ id: `made-${i}`, isIconOutlined: true, ...tab }));
    return says(config());
  });
  return state;
}
