import type { Fake } from "axi-site-kit/testing";

type Json = any;

export const NOTE = "0e0e3333-aaaa-4aaa-8aaa-000000000001";
export const PAGE = "0e0e3333-aaaa-4aaa-8aaa-000000000002";
export const TABLE = "0e0e3333-aaaa-4aaa-8aaa-000000000003";
export const SOURCE = "0e0e3333-aaaa-4aaa-8aaa-000000000004";
export const ADA = "0e0e3333-aaaa-4aaa-8aaa-000000000005";

const link = (id: string): string => `https://app.notion.com/p/${id.replace(/-/g, "")}`;
const ahead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const answer = (said: Json): Json => ({ body: { result: { content: [{ type: "text", text: JSON.stringify(said) }], structuredContent: said }, jsonrpc: "2.0", id: 1 }, unchecked: true });

export interface Notes {
  rows: Json[];
  sent: Json[];
  more: boolean;
}

/** A person with two meeting notes, one of them recorded. */
export default function install(fake: Fake): Notes {
  const row = (Title: string, time: string, id: string, more: Json = {}): Json => ({ Title, Source: "<omitted />", "Created time": time, url: link(id), ...more });
  const world: Notes = { sent: [], more: false, rows: [row("Haftalık | <sync>", "2026-12-21T09:30:00.000Z", NOTE, { Attendees: `["user://${ADA}"]` }), row("Plan", "2026-12-14T09:30:00.000Z", PAGE)] };
  const args = (body: unknown): Json => (body as Json).params.arguments;
  const inside = (body: string, tag = ""): string => `<page url="${link(NOTE)}">\n<content>\n<meeting-notes${tag} view-url="${link(NOTE)}">\n${body}\n</meeting-notes>\n</content>\n</page>`;
  const fits = (one: Json, { property, filter }: Json): boolean => {
    if (property === "title") return one.Title.toLowerCase().includes(filter.value.value.toLowerCase());
    if (property === "attendees") return String(one.Attendees).includes(filter.value[0].value.id);
    const day = one["Created time"].slice(0, 10);
    return filter.operator === "date_is_on_or_after" ? day >= filter.value.value.start_date : day <= filter.value.value.start_date;
  };
  fake.handle("mcp-users", () => answer({ results: [{ id: ADA, name: "Ada", email: "ada@example.com", type: "person" }], has_more: false }));
  fake.handle("mcp-query-meeting-notes", ({ body }) => answer({ results: world.rows.filter((one) => (args(body).filter?.filters ?? []).every((part: Json) => fits(one, part))), has_more: world.more }));
  fake.handle("mcp-fetch", ({ body }) => {
    const { id, include_transcript: spoken } = args(body);
    if (id === PAGE) return answer({ title: "Plan", text: "<page>\n<content>\nno meeting here\n</content>\n</page>" });
    const said = spoken ? `<line speaker="s1" speaker-name="Ada">\nGünaydın.\n</line>\n\n<line speaker="s2">\nHi <all>\n</line>` : `Transcript omitted. Meeting note url: ${link(NOTE)}`;
    return answer({ title: "Haftalık", text: inside(`Haftalık | <sync>\n\n<meeting-notes-section-summary>\n### Kararlar\n- [ ] Raporu yaz\n- [x] Ada'yı ara\n</meeting-notes-section-summary>\n<meeting-notes-section-notes>\nnot ${"uzun ".repeat(1400)}\n</meeting-notes-section-notes>\n<meeting-notes-section-transcript>\n${said}\n</meeting-notes-section-transcript>`, ` attendees="user://${ADA}"`) });
  });
  fake.handle("records", ({ body }) => {
    const map: Json = { __version__: 3 };
    for (const { pointer } of (body as Json).requests) (map[pointer.table] ??= {})[pointer.id] = { spaceId: "s", value: { role: "editor", value: pointer.id === TABLE ? { id: TABLE, type: "collection_view_page", collection_id: SOURCE } : { id: pointer.id, type: "page", properties: { title: [["Sayfa"]] } } } };
    return { body: { recordMap: map }, unchecked: true };
  });
  fake.handle("mcp-meeting-events", () => answer({ accounts: [{ accountId: "acc-1", calendars: [{ name: "İş", events: [{ calendar: { accountId: "acc-1", calendarId: "cal-1" }, eventId: "ev1", summary: "Haftalık", period: { type: "DATE", start: { date: ahead(3) }, end: { date: ahead(4) } } }] }] }], errors: [] }));
  for (const id of ["mcp-create-meeting-note", "mcp-convert-to-meetings-database"]) fake.handle(id, ({ body }) => void world.sent.push(args(body)));
  for (const id of ["rest-meeting-link", "rest-meeting-record"]) fake.handle(id, ({ body }) => void world.sent.push(body));
  return world;
}
