import type { Group } from "axi-site-kit";
import { accept, blocked, followers, following, refuse, removeFollower, requests, restricted } from "./network.ts";
import { read } from "./profile.ts";
import { bell, block, follow, mute, restrict, unblock, unfollow, unmute, unrestrict } from "./relations.ts";
import { download, media, posts, replies, reposts } from "./tabs.ts";

const people: Group = {
  name: "people",
  summary: "People: profile, posts, replies, media, followers; follow, mute, block, restrict",
  subcommands: { view: read, posts, replies, media, reposts, download, followers, following, follow, unfollow, bell, mute, unmute, block, unblock, blocked, restrict, unrestrict, restricted, "remove-follower": removeFollower, requests, accept, refuse },
  fallback: "view",
};
export default people;
