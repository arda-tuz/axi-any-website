import type { Fake, FakeResponse } from "axi-site-kit/testing";
import { ANN, deskOf, ME, refuses, SPACE, type Desk, type Json } from "../share/fake.ts";

export const TEAM_SPACE = "0e0ed19b-f5be-4d3e-8627-a36ba6abd546";
const id = (n: number): string => `0e0e0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const TOKEN = id(32);

export interface SpaceDesk extends Desk {
  gone: string[];
  trusted: Json[];
  emojis: Json[];
  clients: Json[];
  tokens: Json[];
  /** What the audit log answers; nothing: the workspace has no plan for it. */
  audit: Json[] | undefined;
  owner: boolean;
  /** Notion asks who this is before it deletes a workspace. */
  unverified: boolean;
}

/** Two workspaces, of which the first is a free one that this account owns, with a program, a token and an emoji. */
export default function install(fake: Fake): SpaceDesk {
  const state: SpaceDesk = Object.assign(deskOf(fake), {
    gone: [] as string[],
    trusted: [] as Json[],
    emojis: [{ id: id(31), version: 1, space_id: SPACE, name: "shipped", url: "https://example.com/shipped.png", created_time: 1767225600000, created_by_id: ANN, created_by_table: "notion_user", alive: true }] as Json[],
    clients: [{ clientKey: "example-key", displayName: "Example client", clientConfigId: id(33), connections: [{ userId: ME, connectedAt: 1767225600000, lastUsedAt: 1767229200000 }, { userId: ANN, connectedAt: 1767139200000, lastUsedAt: 1767142800000 }] }] as Json[],
    tokens: [{ botId: TOKEN, name: "Backup", createdAt: 1767225600000, status: "active", expiresAt: 1798761600000, lastUsedAt: 1767312000000, ownerUserId: ME, ownerName: "Sample Reader", ownerEmail: "reader@example.com" }] as Json[],
    audit: undefined as Json[] | undefined,
    owner: true,
    unverified: false,
  });
  (state.tables.space ??= {})[SPACE] ??= { id: SPACE, name: "Workshop", invite_link_enabled: true };
  const space = state.tables.space[SPACE] as Json;
  space.settings ??= { enable_ai_feature: true, connection_allowlist_mode: "no_restrictions" };
  const done: FakeResponse = { body: {} };
  const handle = (op: string, handler: (body: Json) => FakeResponse): void => fake.handle(op, ({ body }) => handler(body as Json));
  const emojiMap = (all: Json[]): Json => ({ __version__: 3, custom_emoji: Object.fromEntries(all.map((one) => [one.id, { spaceId: SPACE, value: { value: one, role: "editor" } }])) });

  fake.handle("spaces", (_, fixture) => {
    const body = structuredClone(fixture.response.body) as Json;
    for (const one of Object.values(body)) for (const root of Object.values(one.user_root) as Json[]) root.value.value.space_view_pointers = root.value.value.space_view_pointers.filter((pointer: Json) => !state.gone.includes(pointer.spaceId));
    return { body, unchecked: true };
  });
  handle("space-public", ({ spaceIds }) => ({ body: { results: spaceIds.filter((one: string) => one === SPACE || one === TEAM_SPACE).map((one: string) => (one === SPACE ? { id: one, membershipType: "owner", role: "editor", memberCount: 3, ownerCount: 1, guestCount: 2, planType: "personal", subscriptionTier: "student", domain: "example" } : { id: one, membershipType: "member", role: "read_and_write", memberCount: 8, ownerCount: 2, guestCount: 0, planType: "team", subscriptionTier: "free" })) }, unchecked: true }));
  handle("space-usage", ({ spaceId }) => (spaceId === SPACE ? { body: { cohort: "exempt", current: 0 }, unchecked: true } : spaceId === TEAM_SPACE ? { body: { cohort: "multiplayer_free", current: 640, limit: 1000, estimatedCurrent: 640 } } : refuses(400, "ValidationError", "Invalid input.")));
  handle("space-guests", ({ newDisableGuestsValue }) => ((space.disable_guests = newDisableGuestsValue), done));
  handle("space-patch", ({ settingsPatch }) => (Object.assign(space.settings, settingsPatch), done));
  handle("space-trusted", () => ({ body: { results: state.trusted }, unchecked: true }));
  handle("space-trust", ({ domain, joinSpaceMethod }) => {
    if (domain === "gmail.com") return refuses(400, "ValidationError", "Public email domains are not allowed.");
    state.trusted.push({ id: state.next(), domain, joinSpaceMethod });
    return done;
  });
  handle("space-untrust", ({ trustedDomainId }) => ((state.trusted = state.trusted.filter((one) => one.id !== trustedDomainId)), done));
  handle("space-delete", ({ spaceId }) => state.unverified ? refuses(400, "no_temporary_verification", "Temporary session not verified.") : (state.gone.push(spaceId), { body: { outputKey: "example-output" } }));
  handle("space-leave", ({ spaceId }) => {
    if (spaceId === SPACE) return refuses(400, "ValidationError", "A workspace must have at least one owner.");
    state.gone.push(spaceId);
    return done;
  });
  fake.handle("space-billing", (_, fixture) => (state.owner ? { body: fixture.response.body } : refuses(403, "UnauthorizedError", "Actor does not have access.")));
  handle("space-clients", () => ({ body: { clients: state.clients }, unchecked: true }));
  handle("space-client-off", ({ clientKey, userId }) => {
    for (const one of state.clients) if (one.clientKey === clientKey) one.connections = userId ? one.connections.filter((held: Json) => held.userId !== userId) : [];
    state.clients = state.clients.filter((one) => one.connections.length);
    return done;
  });
  handle("space-tokens", () => ({ body: { tokens: state.tokens, hasMore: false } }));
  handle("space-token-name", ({ botId, name }) => (Object.assign(state.tokens.find((one) => one.botId === botId) as Json, { name }), done));
  handle("space-bot-off", ({ botId }) => ((state.tokens = state.tokens.filter((one) => one.botId !== botId)), done));
  handle("space-audit", () => (state.audit ? { body: { results: state.audit, hasMoreResults: false, nextCursor: "page-2" }, unchecked: true } : refuses(401, "UnauthorizedError", "Unauthorized.")));
  handle("space-emojis", () => ({ body: { recordMap: emojiMap(state.emojis), totalCount: state.emojis.length }, unchecked: true }));
  handle("space-emoji-new", ({ name, url }) => {
    if (state.emojis.some((one) => one.name === name)) return refuses(400, "ValidationError", "An emoji with this name already exists.");
    const made = { ...(state.emojis[0] ?? {}), id: state.next(), name, url, created_by_id: ME, alive: true };
    state.emojis.push(made);
    return { body: { customEmojiId: made.id, recordMap: { __version__: 3, custom_emoji: { [made.id]: { spaceId: SPACE, value: made } } } }, unchecked: true };
  });
  handle("space-emoji-edit", ({ customEmojiId, name, url }) => (Object.assign(state.emojis.find((one) => one.id === customEmojiId) as Json, { name, ...(url ? { url } : {}) }), { body: { customEmojiId, recordMap: { __version__: 3 } } }));
  handle("space-emoji-delete", ({ customEmojiId }) => ((state.emojis = state.emojis.filter((one) => one.id !== customEmojiId)), { body: { customEmojiId, recordMap: { __version__: 3 } } }));
  return state;
}
