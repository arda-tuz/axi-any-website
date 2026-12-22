import type { Group } from "axi-site-kit";
import { articles, download, highlights, mediaList, posts, replies, reposts } from "./lists.ts";
import { affiliates, blocked, followers, following, muted, requests } from "./network.ts";
import { about, follow, profile, unfollow } from "./profile.ts";
import { accept, bell, block, hideReposts, mute, refuse, removeFollower, unblock, unmute } from "./relations.ts";

/** A person: `profile.ts` the head of the page and the follow button, `lists.ts` its tabs, `network.ts` lists of people, `relations.ts` mute, block, bell and requests. */
const people: Group = {
  name: "people",
  summary: "Open anybody's profile and go through all of their posts, replies, reposts, media and articles; see who follows whom; follow, mute, block, and undo each",
  subcommands: { view: profile, posts, replies, reposts, media: mediaList, download, articles, highlights, about, followers, following, affiliates, follow, unfollow, bell, "hide-reposts": hideReposts, mute, unmute, muted, block, unblock, blocked, "remove-follower": removeFollower, requests, accept, refuse },
  fallback: "view",
};
export default people;
