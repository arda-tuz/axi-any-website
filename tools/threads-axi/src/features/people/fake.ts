import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, CEM, connection, DEE, deskOf, FILM, FIRST, ME, NEWS, POEM, threadOf, type Json, type Threads } from "../../../test/e2e/threads.ts";

/** Profiles with their tabs, who follows whom, and every change between the account and a person. */
export default function install(fake: Fake): Threads {
  const { world, read, write } = deskOf(fake);
  read("people-about", ({ target_user_id }) => ({ xth_about_this_profile: { title: "About this profile", name: { label: "Name", is_verified: false }, date_joined: { label: "Joined", value_text: "July 2023" }, former_usernames: target_user_id === ANN ? { label: "Former usernames", value_text: "2" } : null, location: { label: "Based in", value_text: "Netherlands" }, meta_verified: null } }));
  read("people-menu", ({ userID }) => ({ user: world.person(userID) }));
  // A tab in two parts: the second behind the cursor.
  const tab = (id: string, of: (userID: string) => Json[], open = false): void =>
    read(id, ({ userID, after }) => {
      const closed = !open && world.people[userID].private && userID !== ME && !world.people[userID].state.following;
      return { mediaData: connection(closed ? [] : of(userID), { after, size: 2 }) };
    });
  tab("people-media", (id) => (id === ANN ? [threadOf(world.post(FILM)), threadOf(world.post(POEM))] : []));
  tab("people-reposts", (id) => (id === ANN ? [threadOf(world.repostOf(FIRST, ANN, 1_795_000_000))] : []));
  const names: Record<string, string[]> = { followers: [BO, DEE, NEWS], following: [ANN, NEWS, CEM] };
  for (const key of ["followers", "following"] as const) {
    read(`people-${key}`, ({ id, after }) => ({ fetch__XDTUserDict: { id, [key]: connection((names[key] as string[]).map((one) => world.person(one)), { after, size: 2 }) } }));
    // Among the followers of a big account Threads drops the words and gives everybody.
    read(`people-${key}-find`, ({ userID, query }) => ({ user: { id: userID, [`text_app_${key}`]: connection((names[key] as string[]).map((one) => world.person(one)).filter((one) => key === "followers" || one.username.includes(query))) } }));
  }
  read("people-counts", ({ userID }) => ({ user: { id: userID, username: world.people[userID].username }, counts: { total_followers_count: world.people[userID].follower_count, total_following_count: 3 } }));
  read("people-restricted", () => ({ data: { users: Object.keys(world.people).filter((id) => world.people[id].state.is_restricted).map((id) => world.person(id)) } }));
  read("people-requests", () => ({ notifications: connection(Object.keys(world.people).filter((id) => world.people[id].state.incoming_request).map((id) => ({ __typename: "XTHNotifFeedItem", pk: `r${id}`, timestamp: 1_794_300_000, title: { text: world.people[id].username }, subtitle: { text: "Requested to follow you" }, body: { text: "" }, sender_users: { edges: [{ node: { ...world.person(id), igid: id } }] } }))) }));

  const state = (id: string): Json => world.people[id].state;
  write("people-follow", ({ target_user_id: id }) => {
    Object.assign(state(id), world.people[id].private ? { outgoing_request: true } : { following: true });
    return { data: { user: { ...world.person(id) } } };
  });
  write("people-unfollow", ({ target_user_id: id }) => {
    Object.assign(state(id), { following: false, outgoing_request: false });
    return { data: { user: { ...world.person(id) } } };
  });
  const set = (operation: string, key: "userID" | "user_id" | "target_user_id", change: Json): void => write(operation, (variables) => void Object.assign(state(variables[key]), change));
  set("people-mute", "userID", { muting: true });
  set("people-unmute", "userID", { muting: false });
  // A block ends the following in both directions.
  set("people-block", "user_id", { blocking: true, following: false, followed_by: false });
  set("people-unblock", "user_id", { blocking: false });
  set("people-restrict", "user_id", { is_restricted: true });
  set("people-unrestrict", "user_id", { is_restricted: false });
  set("people-remove", "userID", { followed_by: false });
  set("people-accept", "target_user_id", { incoming_request: false, followed_by: true });
  set("people-refuse", "target_user_id", { incoming_request: false });
  let bell: Json = null;
  read("people-bell", ({ userID }) => ({ user: { id: userID, username: world.people[userID].username, text_app_favorite_user_notification_setting: bell } }));
  write("people-bell-set", ({ subscribed_user_id, enable_push: _push, ...rest }) => {
    bell = rest;
    return { data: { id: subscribed_user_id, username: world.people[subscribed_user_id].username, text_app_favorite_user_notification_setting: bell } };
  });
  return world;
}
