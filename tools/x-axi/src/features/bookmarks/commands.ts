import type { Group } from "axi-site-kit";
import { folders, list, search } from "./read.ts";
import { sync } from "./sync.ts";
import { add, createFolder, deleteFolder, move, remove, renameFolder } from "./write.ts";

/** Bookmarks: `read.ts` reads them, `write.ts` changes them, `folders.ts` finds a folder by its name, `sync.ts` keeps a local copy. */
const bookmarks: Group = {
  name: "bookmarks",
  summary: "Read, search, add, remove and sort the bookmarks and their folders",
  subcommands: { list, search, folders, sync, add, remove, move, "create-folder": createFolder, "rename-folder": renameFolder, "delete-folder": deleteFolder },
  fallback: "list",
};
export default bookmarks;
