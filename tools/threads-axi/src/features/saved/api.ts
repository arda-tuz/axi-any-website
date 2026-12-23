import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Saved posts and their folders. */
export const operations = {
  "saved-all": query("BarcelonaSavedPageRefetchableQuery", { requires: ["xdt_text_app_viewer.saved_media.edges"], summary: "the saved posts" }),
  "saved-folders": query("BarcelonaSaveFolderRowsQuery", { requires: ["xth_save_folders[].id", "xth_save_folders[].name"], summary: "the folders of saved posts" }),
  "saved-folder": query("BarcelonaSaveFolderPageRefetchableQuery", { summary: "the posts of a folder" }),
  "saved-add": mutation("useBarcelonaSaveMutationSaveMutation", { summary: "save a post" }),
  "saved-remove": mutation("useBarcelonaSaveMutationUnsaveMutation", { summary: "take a post out of the saved ones" }),
  "saved-file": mutation("useBarcelonaSaveFolderMembershipMutationAddMutation", { summary: "put a saved post into a folder" }),
  "saved-unfile": mutation("useBarcelonaSaveFolderMembershipMutationRemoveMutation", { summary: "take a post out of a folder" }),
  "saved-create": mutation("useBarcelonaCreateSaveFolderMutation", { summary: "make a folder" }),
  "saved-update": mutation("useBarcelonaUpdateSaveFolderMutation", { summary: "rename a folder or change its look" }),
  "saved-delete": mutation("useBarcelonaDeleteSaveFolderMutation", { summary: "delete a folder" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
