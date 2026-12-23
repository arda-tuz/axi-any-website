import type { Fake } from "axi-site-kit/testing";
import { deskOf, ME, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** The switches of the settings page, the notifications and what the feed shows. */
export interface SettingsState {
  world: Substack;
  notifications: Record<string, { email: boolean; push: boolean }>;
  controls: Json;
  switches: Record<string, boolean>;
}
export default function install(fake: Fake): SettingsState {
  const { world, read, write } = deskOf(fake);
  const state: SettingsState = {
    world,
    notifications: { poll: { email: true, push: false }, note_like: { email: false, push: true } },
    controls: { video_preference: 5, auto_play_video: true, hidden_phrases: ["crypto"], interests: [{ tagId: 1, name: "Gardens", sentiment: null }, { tagId: 2, name: "Boats", sentiment: "negative" }, { tagId: 3, name: "Art", sentiment: null }] },
    switches: { autoPlayVideo: true, showBadges: false },
  };
  read("notifications", () => state.notifications);
  write("notifications-set", ({ body }) => {
    const { topic, medium, enabled } = body as { topic: string; medium: "email" | "push"; enabled: boolean };
    (state.notifications[topic] as { email: boolean; push: boolean })[medium] = enabled;
  });
  read("feed-controls", () => state.controls);
  write("feed-controls-set", ({ path, body }) => {
    const name = path.split("/").at(-1) as string;
    const { preference } = body as Json;
    if (name === "interests") for (const { tagId, sentiment } of preference) state.controls.interests.find((one: Json) => one.tagId === tagId).sentiment = sentiment;
    else if (name === "hidden_phrases") for (const { phrase, hidden } of preference) state.controls.hidden_phrases = [...state.controls.hidden_phrases.filter((one: string) => one !== phrase), ...(hidden ? [phrase] : [])];
    else state.controls[name] = preference;
    return { status: "ok" };
  });
  read("settings-read", () => ({ settings: state.switches }));
  write("settings-set", ({ body }) => void (state.switches[(body as Json).settingName] = (body as Json).settingValue));
  write("profile-set", ({ body }) => {
    Object.assign(world.people[ME], body);
    return { ...world.by(ME), profile: world.person(ME) };
  });
  return state;
}
