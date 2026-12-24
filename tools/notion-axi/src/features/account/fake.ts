import type { Fake, FakeResponse } from "axi-site-kit/testing";
import { deskOf, ME, refuses, type Desk, type Json } from "../share/fake.ts";

export const VIEW = "0e0e1284-8d3a-4251-8b03-20de4433d4c5";
export interface AccountDesk extends Desk {
  emails: Json[];
  devices: Json[];
  current: Json;
  support: number;
  deleted: boolean;
}

/** The account of the tests: two addresses, two other devices, everything as Notion sets it at first. */
export default function install(fake: Fake): AccountDesk {
  const T = 1767225600000;
  const device = (id: string, name: string, n: number, here = false): Json => ({ id, user_id: ME, created_at: T, last_login_at: T + n * 60_000, last_login_ip_address: `192.0.2.${n}`, last_login_geographic_location: n === 1 ? "Lisbon" : "Porto", revoked: false, last_seen_time: T + n * 3_600_000, device_name: name, isCurrentDevice: here });
  const state: AccountDesk = Object.assign(deskOf(fake), {
    emails: [{ email: "reader@example.com", isPrimary: true, createdTime: T }, { email: "second@example.com", isPrimary: false, createdTime: T + 60_000 }] as Json[],
    devices: [device("0e0e0000-0000-4000-8000-000000000051", "Example phone", 1), device("0e0e0000-0000-4000-8000-000000000052", "Example laptop", 2)] as Json[],
    current: device("0e0e0000-0000-4000-8000-000000000053", "This one", 3, true),
    support: 0,
    deleted: false,
  });
  const tables = state.tables as Record<string, Record<string, Json>>;
  tables.notion_user = { [ME]: { id: ME, version: 1, name: "Sample Reader", email: "reader@example.com" } };
  tables.user_settings = { [ME]: { id: ME, version: 1, settings: { time_zone: "Europe/Lisbon", preferred_locale: "en-US", start_day_of_week: 1, cookie_consent: { id: "0e0e0000-0000-4000-8000-000000000054", permission: { necessary: true, preference: false, performance: false, targeting: true }, policy_version: "v10" } } } };
  tables.space_view = { [VIEW]: { id: VIEW, version: 1, notify_mobile: true, notify_desktop: true, notify_email: true, settings: { on_app_start: "first_page", notify_slack: { external_bot_id: "example" } } } };
  const user = (): Json => tables.notion_user?.[ME] as Json;
  const settings = (): Json => tables.user_settings?.[ME]?.settings;
  const done: FakeResponse = { body: {} };
  const handle = (op: string, handler: (body: Json) => FakeResponse): void => fake.handle(op, ({ body }) => handler(body as Json));
  handle("account-record", ({ requests }) => {
    const recordMap: Json = { __version__: 3 };
    for (const { pointer } of requests) (recordMap[pointer.table] ??= {})[pointer.id] = { value: { value: tables[pointer.table]?.[pointer.id], role: "editor" } };
    return { body: { recordMap }, unchecked: true };
  });
  handle("account-profile", ({ name, profilePhoto, removeProfilePhoto }) => {
    Object.assign(user(), name === undefined ? {} : { name }, profilePhoto === undefined ? {} : { profile_photo: profilePhoto });
    if (removeProfilePhoto) delete user().profile_photo;
    return { body: { recordMap: { __version__: 3 } } };
  });
  handle("account-emails", () => ({ body: { aliases: state.emails } }));
  handle("account-email-remove", ({ email }) => {
    if (state.emails.find((one) => one.email === email)?.isPrimary) return refuses(400, "ValidationError", "Cannot remove the primary email.");
    state.emails = state.emails.filter((one) => one.email !== email);
    return done;
  });
  handle("account-email-main", ({ email }) => {
    for (const one of state.emails) one.isPrimary = one.email === email;
    return done;
  });
  handle("account-devices", () => ({ body: { devices: state.devices, currentDevice: state.current } }));
  handle("account-device-out", ({ deviceId }) => ((state.devices = state.devices.filter((one) => one.id !== deviceId)), done));
  handle("account-devices-out", () => ((state.devices = []), done));
  handle("account-support", () => ({ body: { userId: ME, ...(state.support ? { expiryTime: state.support } : {}) }, unchecked: true }));
  handle("account-support-set", ({ expiryTime }) => ((state.support = expiryTime), { body: { userId: ME, expiryTime } }));
  handle("account-cookies", ({ id, permission, document_version }) => ((settings().cookie_consent = { id, permission, policy_version: document_version }), done));
  handle("account-delete", () => ((state.deleted = true), done));
  return state;
}
