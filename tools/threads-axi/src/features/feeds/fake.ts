import type { Fake } from "axi-site-kit/testing";
import { connection, deskOf, FILM, ME, POEM, threadOf, type Json, type Threads } from "../../../test/e2e/threads.ts";

/** Feeds: what is in one, its posts, and every change of it. Threads replaces the whole feed on an edit. */
export default function install(fake: Fake): Threads {
  const { world, read, write } = deskOf(fake);
  read("feeds-one", ({ custom_feed_id: id }) => {
    const one = world.feeds[id];
    if (!one || (!one.open && one.by !== ME)) return { feed: null };
    // Of the people only the numbers are given.
    return { feed: { id, feed_name: world.feedName(id), description: one.about, feed_owner: world.person(one.by), feed_followers: { total_followers_count: one.followers ?? 0 }, is_public: one.open, added_topics: { total_topics_count: one.topics.length }, added_users: { total_user_count: one.people.length }, is_following: Boolean(one.followed), is_viewer_owner: one.by === ME, tag_community_info: null, entireListOfAddedUsers_FIXME: { edges: one.people.map((pk: string) => ({ node: { pk, id: pk } })) } } };
  });
  read("feeds-parts", ({ id }) => {
    const one = world.feeds[id];
    return { xdt_text_app_get_interest_feed: { id, feed_name: world.feedName(id), description: one.about, is_public: one.open, added_users: connection(one.people.map((pk: string) => world.person(pk))), added_topics: connection(one.topics.map((name: string) => world.topic(name))) } };
  });
  read("feeds-posts", ({ after }) => ({ results: connection([POEM, FILM].map((code) => threadOf(world.post(code))), { after, size: 1 }) }));
  const whole = ({ feed_name, description, is_public, topic_names, user_ids }: Json): Json => ({ name: feed_name, about: description, open: is_public, topics: topic_names, people: user_ids });
  write("feeds-create", (variables) => {
    const id = world.number();
    world.feeds[id] = { ...whole(variables), by: ME };
    return { xdt_text_app_add_interest_feed: { id, feed_name: world.feedName(id), feed_type: variables.feed_type, tag_community_info: null } };
  });
  write("feeds-edit", ({ id, ...variables }) => void Object.assign(world.feeds[id], whole(variables)));
  write("feeds-delete", ({ id }) => void delete world.feeds[id]);
  write("feeds-add", ({ feed_id, keyword, user_id }) => void (keyword ? world.feeds[feed_id].topics.push(keyword) : world.feeds[feed_id].people.push(user_id)));
  write("feeds-take-out", ({ feed_id, keyword, user_id }) => {
    const one = world.feeds[feed_id];
    one.topics = one.topics.filter((other: string) => world.topic(other).id !== world.topic(keyword).id);
    one.people = one.people.filter((other: string) => other !== user_id);
    return {};
  });
  write("feeds-follow", ({ interestFeedID }) => void (world.feeds[interestFeedID].followed = true));
  write("feeds-unfollow", ({ interestFeedID }) => void (world.feeds[interestFeedID].followed = false));
  return world;
}
