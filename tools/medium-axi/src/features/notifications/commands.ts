import { flagBool, type Group } from "axi-site-kit";
import { shows } from "../../by-page.ts";

export default {
  name: "notifications",
  summary: "The owner's notifications",
  kind: "read",
  fallback: "list",
  subcommands: {
    list: shows({
      path: "notifications list", summary: "The notifications, newest first; opening the page marks them as seen, as it does for the owner", flags: [{ name: "responses", type: "boolean", desc: "Only responses to the owner's stories" }], examples: ["medium-axi notifications list", "medium-axi notifications list --responses"],
      plan: (parsed) => ({ page: "https://medium.com/me/notifications", ...(flagBool(parsed, "responses") ? { first: [{ press: "Responses", within: "[role=tablist]", why: "Opens the tab" }, { ends: "Loading notifications" }], steps: ["Press the tab 'Responses'"] } : {}), holds: "each notification with its date in the line below" }),
    }),
  },
} satisfies Group;
