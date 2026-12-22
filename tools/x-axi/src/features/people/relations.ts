import { defineHandOver, dict, str, usage, type Command, type Dict, type State } from "axi-site-kit";
import { defineChange, noWayBack, wayBack } from "../../change.ts";
import { called, handle } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { handleOf, myself, PERSON, readUser } from "../../person.ts";
import { api, type OperationId } from "./api.ts";
import { asking } from "./network.ts";
import { follows } from "./profile.ts";

/** How the owner's account stands to another one, beyond following: muted, blocked, a follower or not, the bell, the reposts. */
const BIN = "x-axi";
const yes = (value: unknown): string => (value === true ? "yes" : "no");
const relation = (user: Dict): Dict => dict(user.relationship_perspectives);

async function other(given: string, verb: string): Promise<{ name: string; user: Dict; id: string; at: string }> {
  const name = await handleOf(given);
  const user = await readUser(name);
  if (str(user.rest_id) === (await myself()).id) usage(`${handle(user)} is your own account: you cannot ${verb} yourself`);
  return { name, user, id: str(user.rest_id), at: handle(user) };
}

interface Turn {
  name: string;
  operation: OperationId;
  summary: string;
  notes: string[];
  done: string;
  /** The member of the state that changes, and what it becomes. */
  mark: string;
  on: boolean;
  state: (user: Dict) => State;
  /** The way back that nobody has seen work, or the reason why there is none; `user` is absent in the help. */
  undo: (at: string, user?: Dict) => string;
}
/** Read the state, change it only when it differs, read it back until X shows it. */
const turn = ({ name, operation, summary, notes, done, mark, on, state, undo }: Turn): Command =>
  defineChange(api, {
    spec: { path: `people ${name}`, summary, positionals: [PERSON], notes: [...notes, `Undo: ${undo("<person>")}`], examples: [`${BIN} people ${name} @sample_agency`] },
    plan: async (parsed) => {
      const who = await other(parsed.positionals[0] ?? "", name.replace("-", " a "));
      const wanted = on ? "yes" : "no";
      const already = state(who.user)[mark] === wanted;
      return {
        target: called(who.user),
        effect: `${name.replace("-", " ")} ${who.at}`,
        operation,
        input: { body: operation === "people-remove-follower" ? variables("removeFollowerMutation", { targetUserId: who.id }) : { user_id: who.id } },
        done: `${done} ${who.at}`,
        first: state(who.user),
        // Only the mark itself: a block ends follows too, and X shows the two at different moments.
        sets: { [mark]: wanted },
        read: async () => state(await readUser(who.name)),
        settle: true,
        noop: () => (already ? `nothing to do: ${mark.replaceAll("_", " ")} is "${wanted}" for ${who.at}` : undefined),
        check: `${BIN} people ${who.at}`,
        undo: undo(who.at, who.user),
      };
    },
  });

const mutedState = (user: Dict): State => ({ muted: yes(relation(user).muting) });
export const mute = turn({ name: "mute", operation: "people-mute", summary: "Mute a person: their posts leave your feeds, and nothing else changes", notes: ["The person is not told, and a follow stays", "This is about a person; muted words and conversations are other lists of X"], done: "muted", mark: "muted", on: true, state: mutedState, undo: (at) => wayBack(`${BIN} people unmute ${at}`, `the profile, its button "More", "Unmute ${at}"`) });
export const unmute = turn({ name: "unmute", operation: "people-unmute", summary: "Unmute a person", notes: ["The person is not told"], done: "unmuted", mark: "muted", on: false, state: mutedState, undo: (at) => wayBack(`${BIN} people mute ${at}`, `the profile, its button "More", "Mute ${at}"`) });

const blockedState = (user: Dict): State => ({ blocked: yes(relation(user).blocking), you_follow: follows(user), follows_you: yes(relation(user).followed_by) });
export const block = turn({
  name: "block",
  operation: "people-block",
  summary: "Block a person: they cannot follow you, answer you or write to you",
  notes: ["The person can see on your profile that they are blocked", "A block ends the follow in both directions"],
  done: "blocked",
  mark: "blocked",
  on: true,
  state: blockedState,
  undo: (at, user) => {
    const ends = user === undefined ? "" : [follows(user) !== "no" ? `you follow ${at}` : "", relation(user).followed_by === true ? `${at} follows you` : ""].filter(Boolean).join(" and ");
    return `not by command: X takes a block over HTTP and refuses the unblock; \`${BIN} people unblock ${at}\` prints the steps for the page. A follow that the block ends does not come back${ends ? ` (${ends})` : ""}`;
  },
});
/** X takes a block over HTTP and answers the unblock with 404 "that page does not exist". The steps are those that worked in the page. */
export const unblock = defineHandOver({
  spec: { path: "people unblock", summary: "Unblock a person: X takes this from its own page only, so this checks the block and prints the steps for a browser", positionals: [PERSON], notes: ["A follow that the block ended does not come back", "Run it again afterwards to check: `outcome: no-op` means that the person is not blocked"], examples: [`${BIN} people unblock @sample_agency`] },
  plan: async (parsed) => {
    const who = await other(parsed.positionals[0] ?? "", "unblock");
    if (relation(who.user).blocking !== true) return { already: `${who.at} is not blocked`, target: called(who.user) };
    return {
      because: "still blocked: X takes the unblock from its own page only",
      target: called(who.user),
      about: { as: `@${(await myself()).name}`, state: blockedState(who.user) },
      page: `https://x.com/${str(dict(who.user.core).screen_name)}`,
      steps: [
        `Open the page in a browser that is signed in to X as @${(await myself()).name}`,
        `Press the button 'Unblock ${who.at}'`,
        `The question 'Unblock ${who.at}?' comes: press 'Unblock' in it`,
      ],
      recipe: [{ open: `https://x.com/${str(dict(who.user.core).screen_name)}` }, { press: `Unblock ${who.at}`, why: `Asks whether to unblock ${who.at}` }, { press: "Unblock", within: "[role=alertdialog],[role=dialog]", why: `Unblocks ${who.at}` }, { gone: "[role=alertdialog],[role=dialog]" }],
      readBack: `${BIN} people unblock ${who.at}`,
    };
  },
});

export const removeFollower = turn({
  name: "remove-follower",
  operation: "people-remove-follower",
  summary: "Make a person stop following you, without a block",
  notes: ["The person is not told, and can follow you again unless your posts are protected"],
  done: "removed the follower",
  mark: "follows_you",
  on: false,
  state: (user) => ({ follows_you: yes(relation(user).followed_by) }),
  undo: () => noWayBack("only the person can follow you again"),
});

// Two switches of an account that is followed

interface Switch {
  name: string;
  summary: string;
  notes: string[];
  member: "device" | "retweets";
  /** What the state is called, and how a profile tells it. */
  mark: string;
  read: (legacy: Dict) => boolean;
  /** The value X gets for "on". */
  sent: (on: boolean) => boolean;
  done: (on: boolean, at: string) => string;
}
const flip = ({ name, summary, notes, member, mark, read, sent, done }: Switch): Command =>
  defineChange(api, {
    spec: {
      path: `people ${name}`,
      summary,
      positionals: [PERSON, { name: "on|off", desc: "`on` or `off`", required: true }],
      notes: [...notes, "Only for an account you follow, as on the page. Unfollowing resets it"],
      examples: [`${BIN} people ${name} @sample_agency on`, `${BIN} people ${name} @sample_agency off`],
    },
    plan: async (parsed) => {
      const given = parsed.positionals[1]?.toLowerCase();
      if (given !== "on" && given !== "off") usage(`'${parsed.positionals[1]}' is neither on nor off`, [`${BIN} people ${name} <person> <on|off>`]);
      const on = given === "on";
      const who = await other(parsed.positionals[0] ?? "", "do that to");
      if (follows(who.user) !== "yes") usage(`you do not follow ${who.at}: X has this switch for followed accounts only`, [`Follow it first: \`${BIN} people follow ${who.at}\``]);
      const is = (user: Dict): boolean => read(dict(user.legacy));
      const state = (user: Dict): State => ({ [mark]: is(user) ? "on" : "off" });
      return {
        target: called(who.user),
        effect: `${mark.replaceAll("_", " ")}: ${given}`,
        operation: "people-switch",
        input: { body: { id: who.id, [member]: String(sent(on)) } },
        done: done(on, who.at),
        first: state(who.user),
        read: async () => state(await readUser(who.name)),
        settle: true,
        noop: () => (is(who.user) === on ? `${mark.replaceAll("_", " ")} is ${given} already for ${who.at}` : undefined),
        check: `${BIN} people ${who.at}`,
        help: [`Undo: \`${BIN} people ${name} ${who.at} ${on ? "off" : "on"}\``],
      };
    },
  });

export const bell = flip({ name: "bell", summary: "Turn the bell of a person on or off: a notification for each new post", notes: ["The person is not told"], member: "device", mark: "bell", read: (legacy) => legacy.notifications === true, sent: (on) => on, done: (on, at) => `turned the bell of ${at} ${on ? "on" : "off"}` });
export const hideReposts = flip({ name: "hide-reposts", summary: "Hide the reposts of a person from your feeds (on), or show them again (off)", notes: ["The person is not told; their own posts stay in your feeds"], member: "retweets", mark: "hide_reposts", read: (legacy) => legacy.want_retweets === false, sent: (on) => !on, done: (on, at) => `${on ? "hid" : "showed"} the reposts of ${at}` });

// Requests to follow the owner

const ACCEPT_BACK = (at: string): string => wayBack(`${BIN} people remove-follower ${at}`, `your followers, "More" beside the person, "Remove this follower"`);
const answerRequest = (name: "accept" | "refuse", summary: string, notes: string[]): Command =>
  defineChange(api, {
    spec: { path: `people ${name}`, summary, positionals: [PERSON], notes, examples: [`${BIN} people ${name} @sample_writer`] },
    plan: async (parsed) => {
      const accept = name === "accept";
      const who = await other(parsed.positionals[0] ?? "", name);
      const state = (user: Dict, waiting: boolean): State => ({ asks_to_follow: yes(waiting), follows_you: yes(relation(user).followed_by) });
      const waiting = (await asking(who.id)) !== undefined;
      if (!waiting && relation(who.user).followed_by !== true) usage(`${who.at} does not ask to follow you`, [`Run \`${BIN} people requests\` to see who does`]);
      return {
        target: called(who.user),
        effect: accept ? `let ${who.at} follow you` : `refuse the request of ${who.at}`,
        operation: accept ? "people-accept-request" : "people-refuse-request",
        input: { body: variables(accept ? "acceptFollowRequestMutation" : "denyFollowRequestMutation", { userId: who.id }) },
        done: accept ? `accepted the request of ${who.at}` : `refused the request of ${who.at}`,
        first: state(who.user, waiting),
        sets: { asks_to_follow: "no" },
        read: async () => {
          const still = (await asking(who.id)) !== undefined;
          return state(await readUser(who.name), still);
        },
        settle: true,
        noop: () => (waiting ? undefined : `${who.at} follows you already: no request is waiting`),
        check: `${BIN} people requests`,
        undo: accept ? ACCEPT_BACK(who.at) : noWayBack("only the person can ask again"),
      };
    },
  });
export const accept = answerRequest("accept", "Accept a request to follow you", ["The person is told, and sees your protected posts from then on", `Undo: ${ACCEPT_BACK("<person>")}`]);
export const refuse = answerRequest("refuse", "Refuse a request to follow you", ["The person is not told. There is no undo: only they can ask again"]);
