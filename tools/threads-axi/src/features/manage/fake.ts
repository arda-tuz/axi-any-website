import type { Fake } from "axi-site-kit/testing";
import { codeOf } from "../../format.ts";
import { connection, deskOf, ME, refuses, type Json, type Threads } from "../../../test/e2e/threads.ts";

/** The menu of an own post. */
export default function install(fake: Fake): Threads {
  const { world, read, write } = deskOf(fake);
  const set = (id: string, change: (variables: Json) => Json, answer?: Json): void =>
    write(id, (variables) => {
      Object.assign(world.posts[codeOf(variables.post_id ?? variables.mediaID ?? variables.input.media_id)], change(variables));
      return answer;
    });
  const pinned = (where: "is_pinned_to_profile" | "is_pinned_to_parent_post", on: boolean): Json => ({ data: { pinned_post_info: { [where]: on } } });
  set("manage-pin", () => ({ pinned: true }), pinned("is_pinned_to_profile", true));
  set("manage-unpin", () => ({ pinned: false }), pinned("is_pinned_to_profile", false));
  set("manage-pin-reply", () => ({ pinned_reply: true }), pinned("is_pinned_to_parent_post", true));
  set("manage-unpin-reply", () => ({ pinned_reply: false }), pinned("is_pinned_to_parent_post", false));
  set("manage-counts", ({ like_and_view_counts_disabled }) => ({ hidden: like_and_view_counts_disabled }));
  set("manage-archive", () => ({ archived: true }));
  set("manage-unarchive", () => ({ archived: false }));
  write("manage-hide-reply", ({ mediaID }) => {
    const post = world.posts[codeOf(mediaID)];
    if (post.by === ME) return refuses("Cannot hush this post.");
    post.hushed = true;
    return {};
  });
  set("manage-show-reply", () => ({ hushed: false }));
  write("manage-options", ({ mediaID, replyControl, isReplyApprovalEnabled }) => {
    const code = codeOf(mediaID);
    Object.assign(world.posts[code], { who: replyControl, asks: isReplyApprovalEnabled });
    return { record: { media: { id: world.post(code).id, text_post_app_info: { id: `info-${code}`, reply_control: replyControl, is_reply_approval_enabled: isReplyApprovalEnabled } } } };
  });
  // The replies that wait, in parts of one.
  read("manage-pending", ({ post_id, approval_status, after }) => {
    const code = codeOf(post_id);
    const rows = world.codes((post) => post.answers === code && post.waits === approval_status).map((one) => ({ posts: connection([world.post(one)]) }));
    return { media: { id: post_id, text_post_app_info: { id: post_id, reply_approval_info: { pending_replies_by_status: connection(rows, { after, size: 1 }) } } } };
  });
  for (const [path, waits] of [["approve", undefined], ["ignore", "ignored"]] as const)
    write(`manage-${path}`, ({ parentMediaID, replyMediaID }) => {
      const reply = world.posts[codeOf(replyMediaID)];
      if (reply.answers !== codeOf(parentMediaID)) return refuses("Invalid reply.");
      reply.waits = waits;
      return { record: { id: replyMediaID, text_post_app_info: { id: replyMediaID, reply_to_post_id: parentMediaID, reply_approval_info: { pending_reply_status: waits ?? "approved" } } } };
    });
  return world;
}
