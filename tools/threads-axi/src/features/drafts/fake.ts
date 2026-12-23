import type { Fake } from "axi-site-kit/testing";
import { deskOf, POEM, type Json, type Threads } from "../../../test/e2e/threads.ts";

export interface DraftState {
  world: Threads;
  drafts: Json[];
}
/** Drafts and scheduled posts, which Threads keeps in one list. A change replaces the whole draft. */
export default function install(fake: Fake): DraftState {
  const { world, read, write } = deskOf(fake);
  const drafts: Json[] = [
    { id: "1172000000000001", reply_control: "EVERYONE", update_time: 1_794_300_000, items: [{ text: "Half a thought" }, { text: "The other half", quoted_post_id: world.post(POEM).pk }] },
    { id: "1172000000000002", reply_control: "FOLLOWERS_ONLY", update_time: 1_794_400_000, schedule_publish_status: "SCHEDULED", schedule_publish_time: 1_893_456_000, items: [{ text: "Happy new year" }] },
    { id: "1172000000000003", reply_control: "EVERYONE", update_time: 1_794_200_000, items: [{ text: "With a picture", media_attachments: [{ id: "m1" }] }] },
  ];
  const find = (id: string): Json => drafts.find((one) => one.id === id);
  const shown = ({ items, ...one }: Json): Json => ({ schedule_publish_status: "UNKNOWN", ...one, limit_by_region: [], draft_thread_items: { nodes: items.map((item: Json, i: number) => ({ inline_stickers: [], media_attachments: [], tag_header: null, ...item, id: `i${i}`, quoted_post: item.quoted_post_id ? world.post(POEM) : null })) } });
  const keep = ({ draft_thread_items, reply_control }: Json): Json => ({ items: draft_thread_items, reply_control: reply_control.toUpperCase() });
  read("drafts-all", () => ({ xth_threads_viewer: { drafts: { nodes: drafts.map(shown) } } }));
  write("drafts-create", (variables) => {
    const made = { id: `117200000000${++world.next}0`, update_time: Math.floor(Date.now() / 1000), ...keep(variables) };
    drafts.unshift(made);
    return { xth_create_draft_thread: { draft_thread: shown(made) } };
  });
  write("drafts-update", ({ draft_thread_id, ...variables }) => void Object.assign(find(draft_thread_id), keep(variables)));
  write("drafts-schedule", ({ input }) => {
    const state = { schedule_publish_status: input.schedule_publish_state, schedule_publish_time: input.schedule_publish_time };
    Object.assign(find(input.draft_id), state);
    return { xdt_text_app_schedule_draft: { success: true, ...state } };
  });
  write("drafts-delete", ({ draft_thread_id }) => void drafts.splice(drafts.indexOf(find(draft_thread_id)), 1));
  return { world, drafts };
}
