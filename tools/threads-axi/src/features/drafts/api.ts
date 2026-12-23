import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Drafts, and those with a time at which Threads publishes them. */
export const operations = {
  "drafts-all": query("BarcelonaComposerDraftsDialogDraftsQuery", { requires: ["xth_threads_viewer.drafts.nodes"], summary: "drafts and scheduled posts" }),
  "drafts-create": mutation("useTHDraftCreateMutationMutation", { requires: ["xth_create_draft_thread.draft_thread.id"], summary: "keep a draft" }),
  "drafts-update": mutation("useBarcelonaDraftUpdateMutationMutation", { summary: "replace what a draft holds" }),
  "drafts-schedule": mutation("useTHSchedulePostMutationMutation", { summary: "set or take away the time of a draft" }),
  "drafts-delete": mutation("useBarcelonaDraftDeleteMutationMutation", { summary: "delete a draft" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
