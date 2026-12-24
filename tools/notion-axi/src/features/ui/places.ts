import { currentWorkspace } from "../../workspace.ts";

export const HOME = "https://app.notion.com";

/** The settings the page opens by address: `/?target=<name>`. */
const SETTINGS: Record<string, string> = {
  profile: "profile",
  preferences: "user_settings",
  notifications: "notifications",
  "mail-and-calendar": "mail_and_calendar",
  "meeting-notes": "meeting_notes",
  general: "settings",
  members: "members",
  teamspaces: "teams",
  connections: "integrations",
  mcp: "integrations_mcp",
  imports: "imports",
  security: "security",
  plans: "plans",
  billing: "billing",
  "ai-usage": "creditdash",
};

/** Pages of the site that are no page of the workspace. */
const PLACES: Record<string, string> = { home: "/home", ai: "/ai", meetings: "/meet", inbox: "/inbox", library: "/library", agents: "/agents", templates: "/marketplace", calendar: "https://calendar.notion.so" };

export const placeNames = [...Object.keys(PLACES), ...Object.keys(SETTINGS)];

export async function settings(name: keyof typeof SETTINGS & string): Promise<string> {
  return `${HOME}/?target=${SETTINGS[name]}&spaceId=${(await currentWorkspace()).id}`;
}

export async function placeOf(name: string): Promise<string | undefined> {
  const place = PLACES[name.toLowerCase()];
  if (place) return place.startsWith("http") ? place : `${HOME}${place}`;
  return name.toLowerCase() in SETTINGS ? settings(name.toLowerCase()) : undefined;
}
