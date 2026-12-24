import type { Fake } from "axi-site-kit/testing";
import { asked, bare, idOf, mapFor, may, says, searchIn, type Doc } from "../search/fake.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

export interface ListWorld {
  docs: Doc[];
  visits: Array<{ id: string; at: number }>;
  sidebar: Record<string, string[]>;
  meetings: Json[];
}

/** A page with pages, a database with rows, and a column in between; 30 pages opened one after the other. */
export default function install(fake: Fake): ListWorld {
  const docs: Doc[] = [
    { id: idOf(1), title: "Garden", content: [idOf(3), idOf(50), idOf(4)], edited: may(3) },
    { id: idOf(50), title: "", type: "column_list", parent: idOf(1), content: [idOf(2)] },
    { id: idOf(2), title: "Mint", parent: idOf(50), content: [idOf(6)] },
    { id: idOf(3), title: "River walk", parent: idOf(1) },
    { id: idOf(4), title: "Plants", type: "collection_view_page", source: idOf(40), parent: idOf(1) },
    { id: idOf(5), title: "Sage", parent: idOf(40), table: "collection" },
    { id: idOf(6), title: "Mint tea", parent: idOf(2), content: [idOf(7)] },
    { id: idOf(7), title: "Mint tea, cold", parent: idOf(6) },
    { id: idOf(8), title: "Empty" },
    ...Array.from({ length: 30 }, (_, i) => ({ id: idOf(100 + i), title: `Page ${i + 1}`, parent: idOf(8), table: "gone" })),
  ];
  const state: ListWorld = {
    docs,
    visits: docs.filter((doc) => doc.title.startsWith("Page")).map((doc, i) => ({ id: doc.id, at: may(20) - i * 60_000 })),
    sidebar: { favorites: [idOf(2), idOf(4)], shared: [], private: [idOf(1), idOf(8)], recent: [idOf(1), idOf(2), idOf(3)] },
    meetings: [{ Title: "Weekly", "Created time": "2026-05-04T09:00:00.000Z", "Last edited time": "2026-05-04T10:00:00.000Z", Source: "<omitted />", "Created by": "user://0e0e70ff-6bc8-48e0-8cd0-6c882077435f", url: `https://app.notion.com/p/${bare(idOf(9))}` }],
  };
  const title = (id: string): string => docs.find((doc) => doc.id === id)?.title ?? "";
  // The search knows pages and databases; a column is only on the way to them.
  fake.handle("list-find", ({ body }, fixture) => {
    const found = searchIn(docs, { ...(body as Json), excludedBlockIds: [...((body as Json).excludedBlockIds ?? []), idOf(50)] }, fixture as Json);
    const ids = ((found.body as Json).results as Json[]).map((hit) => hit.id as string);
    return { body: { ...(found.body as Json), recordMap: mapFor(docs, ids) }, unchecked: true };
  });
  fake.handle("recent-visits", ({ body }) => {
    const { limit, beforeTimestamp = Infinity } = body as Json;
    const pages = state.visits.filter((one) => one.at < beforeTimestamp).slice(0, limit);
    return { body: { pages: pages.map((one) => ({ id: one.id, name: title(one.id), visitedAt: one.at })), recordMap: mapFor(docs, pages.map((one) => one.id)) }, unchecked: true };
  });
  fake.handle("mcp-list-pages", ({ body }) => {
    const { source, limit, cursor } = asked(body);
    const from = Number(String(cursor ?? "offset:0").split(":")[1]);
    const ids = state.sidebar[source] ?? [];
    return says({ results: ids.slice(from, from + limit).map((id) => ({ type: docs.find((doc) => doc.id === id)?.source ? "database" : "page", url: `https://app.notion.com/p/${bare(id)}?pvs=204`, title: title(id) })), ...(from + limit < ids.length ? { nextCursor: `offset:${from + limit}` } : {}) });
  });
  fake.handle("mcp-meetings", ({ body }) => {
    const words = asked(body).filter?.filters?.[0]?.filter?.value?.value;
    return says({ results: state.meetings.filter((one) => typeof words !== "string" || one.Title.includes(words)), has_more: false });
  });
  fake.handle("records", ({ body }) => {
    const ids = (body as Json).requests.map((one: Json) => one.pointer.id).filter((id: string) => docs.some((doc) => doc.id === id || doc.source === id));
    return ids.length ? { body: { recordMap: mapFor(docs, ids) }, unchecked: true } : undefined;
  });
  return state;
}
