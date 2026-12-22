import type { Group } from "axi-site-kit";
import { about, explore, feed, find, members, own, read, topics } from "./read.ts";
import { join, leave } from "./write.ts";

/** Communities: `read.ts` finds and reads them, `write.ts` goes in and out; `one.ts` is a community by itself. */
const communities: Group = {
  name: "communities",
  summary: "Read the posts of communities, find communities, see their rules and members, join and leave",
  subcommands: { mine: own, feed, read, view: about, members, find, explore, topics, join, leave },
  fallback: "mine",
};
export default communities;
