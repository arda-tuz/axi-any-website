import { dict, num, str, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import type { Audience } from "./audience.ts";
import type { ClassGroup } from "./class-page.ts";

/**
 * Saved drafts of the New Post form (the Drafts and Scheduled bins above the feed): the first page of
 * the feed carries them all, each one the whole form as `network.save_draft` got it. A scheduled post
 * is a draft with `scheduled`, its send time in ms.
 */

export interface SavedDraft {
  id: string;
  draft: Dict;
}

/** The drafts and scheduled posts of a class, newest saved first, as the page orders its bins. */
export async function savedDrafts(nid: string): Promise<SavedDraft[]> {
  const answer = dict(await api.call("saved-drafts", { body: { nid, sort: "date_desc", offset: 0, limit: 1 } }));
  return Object.entries(dict(answer.drafts))
    .map(([id, value]) => ({ id: str(dict(value).id, id), draft: dict(value) }))
    .sort((a, b) => str(b.draft.created_at).localeCompare(str(a.draft.created_at)));
}

export const isScheduled = (draft: Dict): boolean => num(draft.scheduled) > 0;
export const draftSummary = (draft: Dict): string => str(dict(draft.txt).post_summary) || "(no summary)";

export function draftType(draft: Dict): "question" | "note" | "poll" {
  const btn = dict(draft.btn);
  return btn.post_type_poll === true ? "poll" : btn.post_type_note === true ? "note" : "question";
}

/** Who a draft goes to, from the form it holds (`groups` names a group; without it the group's id stands). */
export function draftAudience(draft: Dict, nid: string, groups: ClassGroup[] = []): Audience {
  const btn = dict(draft.btn);
  const chosen = Object.keys(dict(draft.selectedPrivateUsers));
  if (btn.class_subgroup === true) {
    const id = str(dict(draft.txt).subgroup_dropdown);
    return { kind: "group", groupRef: id, group: groups.find((one) => one.id === id) ?? { id, name: id }, instructors: false, me: false, users: [] };
  }
  if (btn.individual_members === true || (btn.entire_group === false && chosen.length > 0)) {
    return { kind: "private", instructors: chosen.includes(`instr_${nid}`), me: false, users: chosen.filter((id) => id !== `instr_${nid}`) };
  }
  return { kind: "class", instructors: false, me: false, users: [] };
}

/** A draft that goes to a group: its name is on the class page. */
export const toGroup = (draft: Dict): boolean => dict(draft.btn).class_subgroup === true;

/** The instructor's Posting Options of the form. */
export interface PostingOptions {
  announcement: boolean;
  emailNow: boolean;
  readingList: boolean;
  until?: number;
  readToPost: boolean;
  schedule?: number;
}

export interface DraftForm {
  nid: string;
  type: string;
  summary: string;
  content: string;
  editor: string;
  folders: string[];
  who: Audience;
  /** The account's id: the form lists the account among the chosen people only when it was chosen (`--to me`). */
  me?: string;
  anonymous?: string;
  options?: PostingOptions;
  /** Save over this draft. */
  id?: string;
}

/** The New Post form as `network.save_draft` sends it (every member the page sends, captured 2026-12-21). */
export function draftForm({ nid, type, summary, content, editor, folders, who, me, anonymous, options, id }: DraftForm): Dict {
  const chosen: Dict = {};
  if (who.kind === "private") for (const one of [...(who.instructors ? [`instr_${nid}`] : []), ...who.users, ...(who.me && me ? [me] : [])]) chosen[one] = 1;
  return {
    content,
    editorType: editor,
    selectedPrivateUsers: chosen,
    folders,
    btn: {
      post_type_note: type === "note", post_type_poll: type === "poll", post_type_question: type === "question", class_live: false,
      entire_group: who.kind === "class", class_subgroup: who.kind === "group", individual_members: who.kind === "private",
      selections_allowed_one: true, selections_allowed_more: false, poll_close_date_after: true, poll_close_date_never: 0,
      show_poll_results_before_member_votes: true, show_poll_results_after_member_votes: false, show_poll_results_after_poll_closes: false, show_poll_results_keep_private: false,
      revotes_no: true, revotes_yes: false, poll_anonymity_everyone: true, poll_anonymity_nobody: false, poll_anonymity_students: false,
      publish_later: false, publish_now: true,
      ...(options?.announcement ? { posting_options_announcement: true } : {}),
      posting_options_bypass_email: options?.emailNow ?? false, notify_mobile_update_input: false,
      must_read: options?.readingList ? true : 0, must_read_manual: options?.until === undefined, must_read_to_post: options?.readToPost ?? false, must_read_expire: options?.until ?? null,
      schedule_later: options?.schedule !== undefined, schedule_later_time: options?.schedule ?? null,
    },
    // The dropdown holds the chosen group; the form opens with the instructors' (seen in both bins).
    txt: { subgroup_dropdown: who.kind === "group" ? str(who.group?.id) : `instr_${nid}`, post_summary: summary, input_poll_explanation: "", poll_close_date_menu: 48, new_post_anonymity: anonymous ?? "no" },
    questions: [{ answers: [], explanation: "" }],
    ...(id ? { id } : {}),
  };
}
