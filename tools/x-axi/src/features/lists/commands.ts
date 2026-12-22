import type { Group } from "axi-site-kit";
import { find, followers, members, of, own, read } from "./read.ts";
import { order, pin, unpin } from "./tabs.ts";
import { add, create, edit, follow, remove, takeOut, unfollow } from "./write.ts";

/** Lists: `read.ts` finds and reads them, `write.ts` changes them, `tabs.ts` pins them to Home; `one.ts` is a list by itself. */
const lists: Group = {
  name: "lists",
  summary: "Read, find, make and change lists of accounts, and pin lists and topics as tabs of Home",
  subcommands: { mine: own, read, find, of, members, followers, create, edit, delete: remove, add, "take-out": takeOut, follow, unfollow, pin, unpin, order },
  fallback: "mine",
};
export default lists;
