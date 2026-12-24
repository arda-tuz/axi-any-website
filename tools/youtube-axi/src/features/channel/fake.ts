import type { Fake } from "axi-site-kit/testing";
import { deskOf, type Json, type YouTube } from "../../../test/e2e/youtube.ts";

/** Subscriptions and bells. */
export default function install(fake: Fake): YouTube {
  const { world, write } = deskOf(fake);
  // Without the button's own parameter YouTube subscribes with the bell switched off.
  const set = (ids: string[], subscribed: boolean, params?: string): Json => {
    for (const id of ids) Object.assign(world.channels[id], { subscribed, bell: subscribed && params === "EgIIAhgA" ? "OCCASIONAL" : "NONE" });
    return { actions: ids.map((channelId) => ({ updateSubscribeButtonAction: { subscribed, channelId } })) };
  };
  write("subscribe", ({ channelIds, params }) => set(channelIds, true, params));
  write("unsubscribe", ({ channelIds }) => set(channelIds, false));
  write("bell", ({ params }) => {
    const bytes = Buffer.from(decodeURIComponent(params), "base64");
    const id = bytes.subarray(2, 26).toString();
    world.channels[id].bell = { 1: "OCCASIONAL", 2: "ALL", 3: "NONE" }[bytes[29] as number];
    return { actions: [] };
  });
  return world;
}
