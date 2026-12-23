import { ask as askShared } from "../../api.ts";
import { dict, dicts, flagString, num, str, usage, type Command, type Dict, type FlagSpec } from "axi-site-kit";
import { personTabs } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, nextOf, nodes, OPEN_PERSON, PERSON_COLUMNS, personRow, who } from "../../format.ts";
import { defineList, repeat } from "../../listing.ts";
import { loadPerson, ofPerson, PERSON } from "../../refs.ts";
import { api, ask, input } from "./api.ts";
import { pageOf } from "./profile.ts";

/** Who follows whom, whom the account shut out, and who asks to follow it. */
const FIND: FlagSpec = { name: "find", type: "string", value: "<name>", desc: "Only people with this in their name" };

const network = (key: "followers" | "following"): Command =>
  defineList(
    {
      path: `people ${key}`,
      summary: key === "followers" ? "Who follows a person" : "Whom a person follows",
      name: "people",
      noun: "person",
      nouns: "people",
      per: "about 20 people",
      columns: PERSON_COLUMNS,
      positionals: [{ ...PERSON, required: false }],
      flags: [FIND],
      notes: ["Without a name: your own", "Threads shows nobody the whole list of a big account; `count` is its own", "`--find` is Threads' own search. Among the followers of a big account it finds only some"],
      examples: [`${BIN} people ${key} @openai`, `${BIN} people ${key} @openai --find anna`],
    },
    async (parsed, full) => {
      const given = parsed.positionals[0] ?? "me";
      const find = flagString(parsed, "find");
      const { id, name, answer: counts } = await ofPerson(given, (userID) => ask("people-counts", { shouldFetchMutualsCount: true, userID }));
      const tab = key === "followers" ? "Followers" : "Following";
      const connection = (answer: Dict): unknown => dict(answer.fetch__XDTUserDict ?? answer.user)[find ? `text_app_${key}` : key];
      return {
        list: `people ${key} ${id} ${find ?? ""}`,
        emptyScope: find ? `with "${find}" in the name that Threads names` : "that Threads names",
        view: `${key === "followers" ? `followers of @${name}` : `people @${name} follows`}${find ? ` with "${find}" in the name` : ""}, as Threads orders them`,
        ask: (cursor) => (find ? ask(`people-${key}-find`, { first: 50, query: find, userID: id }) : ask(`people-${key}`, { after: cursor, first: 20, id })),
        // For the followers of a big account Threads drops the words and gives its first fifty.
        rows: (answer) => nodes(connection(answer)).filter((person) => !find || who(person).toLowerCase().includes(find.toLowerCase())).map((person) => personRow(person, full)),
        ...(find ? {} : { next: (answer: Dict) => nextOf(connection(answer)) }),
        ...(find ? {} : { total: () => num(dict(counts.counts)[key === "followers" ? "total_followers_count" : "total_following_count"]) }),
        page: pageOf(name),
        tabs: personTabs(name, tab),
        open: OPEN_PERSON,
        command: `${BIN} people ${key} @${name}${repeat(parsed, ["find"])}`,
      };
    },
  );
export const followers = network("followers");
export const following = network("following");

export const blocked = defineList(
  { path: "people blocked", summary: "Whom you blocked", name: "people", noun: "person", nouns: "people", per: "50 people", columns: ["name"], examples: [`${BIN} people blocked`] },
  async () => ({
    list: "people blocked",
    view: "whom you blocked, newest first",
    ask: (after) => askShared("people-blocked", { after, before: null, first: 50, last: null }),
    rows: (answer) => nodes(answer.results).map((person) => ({ id: `@${str(person.username)}`, name: str(person.full_name) || "-" })),
    next: (answer) => nextOf(answer.results),
    page: `${HOME}/settings/privacy`,
    open: OPEN_PERSON,
    command: `${BIN} people blocked`,
    help: [`Unblock: \`${BIN} people unblock <id>\``],
  }),
);
export const restricted = defineList(
  { path: "people restricted", summary: "Whom you restricted", name: "people", noun: "person", nouns: "people", per: "all of them", columns: ["name"], examples: [`${BIN} people restricted`] },
  async () => ({
    list: "people restricted",
    view: "whom you restricted",
    ask: () => ask("people-restricted"),
    rows: (answer) => dicts(dict(answer.data).users).map((person) => ({ id: `@${str(person.username)}`, name: str(person.full_name) || "-" })),
    page: `${HOME}/settings/privacy`,
    open: OPEN_PERSON,
    command: `${BIN} people restricted`,
    help: [`Lift it: \`${BIN} people unrestrict <id>\``],
  }),
);

export const requests = defineList(
  { path: "people requests", summary: "Who asks to follow you", name: "people", noun: "request", per: "20 requests", columns: ["name", "at", "says"], examples: [`${BIN} people requests`] },
  async () => ({
    list: "people requests",
    view: "requests to follow you, newest first",
    ask: (after) => ask("people-requests", { after, first: 20, selected_filters: "text_post_app_private_follow_requests" }),
    rows: (answer) =>
      nodes(answer.notifications)
        .filter((row) => nodes(row.sender_users).length)
        .map((row) => {
          const person = nodes(row.sender_users)[0] as Dict;
          return { id: `@${str(person.username)}`, name: str(person.full_name) || "-", at: new Date(num(row.timestamp) * 1000).toISOString().slice(0, 16).replace("T", " "), says: str(dict(row.subtitle).text) || str(dict(row.body).text) || "-" };
        }),
    next: (answer) => nextOf(answer.notifications),
    page: `${HOME}/activity/requests`,
    open: OPEN_PERSON,
    command: `${BIN} people requests`,
    emptyScope: "to follow you",
    help: [`Answer one: \`${BIN} people accept <id>\` or \`${BIN} people refuse <id>\``],
  }),
);

/** What a request to follow and a follower have in common: the profile says what stands between the two. */
const oneWay = (path: "accept" | "refuse" | "remove-follower", operation: "people-accept" | "people-refuse" | "people-remove", summary: string, member: "incoming_request" | "followed_by", missing: string, notes: string[]): Command =>
  defineChange(api, {
    spec: { path: `people ${path}`, summary, positionals: [PERSON], notes, examples: [`${BIN} people ${path} @sample_reader`] },
    plan: async (parsed) => {
      const state = (person: Dict): Record<string, string> => ({ [member === "incoming_request" ? "asks to follow you" : "follows you"]: dict(person.friendship_status)[member] ? "yes" : "no" });
      const person = await loadPerson(parsed.positionals[0]);
      const id = str(person.pk);
      const first = state(person);
      const [field] = Object.keys(first) as [string];
      if (first[field] === "no") usage(`${who(person)} ${missing}`, [`See \`${BIN} people ${member === "incoming_request" ? "requests" : "followers"}\``]);
      return { target: who(person), effect: summary.toLowerCase(), operation, input: input(operation, operation === "people-remove" ? { userID: id } : { target_user_id: id }), done: `${field}: no`, sets: { [field]: "no" }, first, read: async () => state(await loadPerson(`@${str(person.username)}`)), settle: true, check: `${BIN} people view @${str(person.username)}` };
    },
  });
export const accept = oneWay("accept", "people-accept", "Accept somebody's request to follow you", "incoming_request", "does not ask to follow you", ["They see your private posts from then on"]);
export const refuse = oneWay("refuse", "people-refuse", "Refuse somebody's request to follow you", "incoming_request", "does not ask to follow you", ["They are not told, and can ask again"]);
export const removeFollower = oneWay("remove-follower", "people-remove", "Remove somebody from your followers", "followed_by", "does not follow you", ["They are not told, and can follow again"]);
