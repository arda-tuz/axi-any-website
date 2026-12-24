import { defineApi } from "axi-site-kit";
import { tube } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  notifications: tube("notification/get_notification_menu", { summary: "the window behind the bell; opening it sets the number on the bell to 0" }),
  unseen: tube("notification/get_unseen_count", { summary: "the number on the bell" }),
};
export const api = defineApi(site, operations);
