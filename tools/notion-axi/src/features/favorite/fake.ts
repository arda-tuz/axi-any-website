import type { Fake } from "axi-site-kit/testing";
import { asked, bare, idOf, says } from "../search/fake.ts";

export interface FavoriteWorld {
  ids: string[];
}

/** The favorites as an ordered list. A page nobody knows is refused as the server does it: with words, not with an error status. */
export default function install(fake: Fake): FavoriteWorld {
  const state: FavoriteWorld = { ids: [idOf(1), idOf(2), idOf(3)].map(bare) };
  fake.handle("mcp-favorites", ({ body }) => {
    const { page_urls, favorited, position } = asked(body);
    const ids = page_urls.map((url: string) => /[0-9a-f]{32}/.exec(url)?.[0] as string);
    if (ids.includes(bare(idOf(404)))) return { body: { jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: JSON.stringify({ name: "APIResponseError", code: "object_not_found", status: 404, message: "Could not find page." }) }] } }, unchecked: true };
    const others = state.ids.filter((id) => !ids.includes(id));
    if (!favorited) state.ids = others;
    else if (!position) state.ids = [...ids.filter((id: string) => !state.ids.includes(id)), ...state.ids];
    else {
      const at = position.type === "start" ? 0 : position.type === "end" ? others.length : others.indexOf(/[0-9a-f]{32}/.exec(position.page_url)?.[0] as string) + 1;
      state.ids = [...others.slice(0, at), ...ids, ...others.slice(at)];
    }
    return says({ page_urls, favorited, ...(position ? { position } : {}) });
  });
  fake.handle("favorite-list", () => says({ results: state.ids.map((id) => ({ type: "page", url: `https://app.notion.com/p/${id}`, title: `Page ${Number(id.slice(-6))}` })) }));
  return state;
}
