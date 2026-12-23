import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, connection, deskOf, DEE, MINE, NEWS, ONMINE, type Json, type Threads } from "../../../test/e2e/threads.ts";

/** The page Activity: headings between the rows, and the number of what is new. */
export default function install(fake: Fake): Threads {
  const { world, read, write } = deskOf(fake);
  let fresh = 2;
  const row = (id: string, notif_name: string, says: string, text = "", post?: string): Json => ({ __typename: "XTHNotifFeedItem", pk: `n${notif_name.length}${id}`, edge_id: "", notif_name, timestamp: 1_794_300_000, title: { text: world.people[id].username }, subtitle: { text: says }, body: { text }, sender_users: { edges: [{ node: { ...world.person(id), igid: id } }] }, ...(post ? { ufi_media: world.post(post) } : {}) });
  const heading = (bucket_type: string): Json => ({ __typename: "XTHNotifFeedBucketHeader", bucket_type });
  read("notifications-list", ({ selected_filters, after }) => {
    const all = selected_filters === "text_post_app_replies" ? [row(ANN, "text_post_app_replies", "Replied to you", "A fine post", ONMINE)] : [heading("NEW"), row(ANN, "text_post_app_replies", "Replied to you", "A fine post", ONMINE), row(BO, "text_post_app_like", "", "My own post", MINE), heading("EARLIER"), row(DEE, "follow_request", "Requested to follow you"), row(NEWS, "suggestion", "Suggested for you")];
    return { notifications: connection(all, { after, size: selected_filters ? 9 : 4 }) };
  });
  read("notifications-count", () => ({ xdt_text_app_notification_badge: { total_count: fresh } }));
  write("notifications-seen", () => void (fresh = 0));
  return world;
}
