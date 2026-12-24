import type { Group } from "axi-site-kit";
import { audit, disconnect, list as connections, tokenRename, trust, trusted, untrust } from "./access.ts";
import { add, edit, list as emoji, remove as emojiDelete } from "./emoji.ts";
import { plan } from "./money.ts";
import { create, exportAll, exports, leave, list, remove, set, settings, use } from "./spaces.ts";

const workspace: Group = {
  name: "workspace",
  summary: "The workspaces of the account: which one is in use, settings, plan, connections, emojis, export",
  subcommands: {
    list, use, settings, set, plan, create, delete: remove, leave, export: exportAll, exports,
    connections, disconnect, "token-rename": tokenRename, trusted, trust, untrust, audit,
    emoji, "emoji-add": add, "emoji-edit": edit, "emoji-delete": emojiDelete,
  },
  fallback: "list",
};

export default workspace;
