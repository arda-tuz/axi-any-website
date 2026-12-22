import { dict, dicts, fail, flagString, str, usage, type Command, type State } from "axi-site-kit";
import { defineChange, noWayBack, wayBack } from "../../change.ts";
import { decode } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import type { TheCommunity } from "../../community.ts";
import { COMMUNITY, findCommunity, naming, readCommunity, standing, WHY } from "./one.ts";

/** Going in and out. A membership is public, so nothing of this was ever sent live. */
const BIN = "x-axi";
/** The length of the field on the page. */
const ANSWER_MAX = 280;

const state = (one: TheCommunity | undefined): State => ({ you: one ? standing(one) : "-" });
const BACK = { join: (id: string) => wayBack(`${BIN} communities leave ${id}`, "the community, its button 'Joined', 'Leave'"), leave: (id: string) => wayBack(`${BIN} communities join ${id}`, "the community, 'Join'") };
const PUBLIC = "A membership is public, and the moderators see it";

export const join: Command = defineChange(api, {
  spec: {
    path: "communities join",
    summary: "Join a community, or ask to be let in where a moderator decides",
    positionals: [COMMUNITY],
    flags: [{ name: "answer", type: "string", value: "<text>", desc: `Only where a moderator decides: your answer to the community's question, at most ${ANSWER_MAX} characters` }],
    notes: [PUBLIC, "Read the rules first: `communities view`. A request cannot be taken back", `Undo of a membership: ${BACK.join("<community>")}`],
    examples: [`${BIN} communities join 1000000000000000301`, `${BIN} communities join 1000000000000000302 --answer "I grow herbs"`],
  },
  plan: async (parsed) => {
    const answer = flagString(parsed, "answer")?.trim() ?? "";
    if ([...answer].length > ANSWER_MAX) usage(`the answer has at most ${ANSWER_MAX} characters, this one ${[...answer].length}`);
    const one = await readCommunity(parsed.positionals[0] ?? "");
    const there = one.role !== "NonMember" || one.noJoin === "ViewerRequestPending";
    const asking = one.noJoin === "ViewerRequestRequired";
    if (!there && one.noJoin && !asking) fail(site.errorCode, `you cannot join the ${naming(one)}: ${one.noJoinSaid || WHY[one.noJoin] || one.noJoin}`, ["Nothing was sent", `Everybody can read it: \`${BIN} communities read ${one.id}\``]);
    if (!there && !asking && answer) usage("this community asks nothing: join it without --answer");
    const question = decode(str(one.community.question));
    const rules = dicts(one.community.rules).map((rule) => decode(str(rule.name)));
    return {
      target: naming(one),
      effect: `${asking ? `ask its moderators to let you in${question ? `; their question: ${JSON.stringify(question)}` : ""}` : "join it"}${rules.length ? `; its rules: ${rules.join("; ")}` : ""}`,
      operation: asking ? "communities-ask" : "communities-join",
      input: { body: asking ? variables("communityJoinButtonRequestMutation", { communityId: one.id, answer }) : variables("communityJoinButtonJoinMutation", { communityId: one.id }) },
      done: asking ? `asked to be let into ${one.name}; a moderator decides` : `joined ${one.name}`,
      first: state(one),
      noop: () => (there ? `you are there already: ${standing(one)}` : undefined),
      // A refusal comes with status 200 and another type.
      after: (sent) => {
        const refused = dict(dict(sent).community_join_request_create).__typename;
        if (asking && refused !== "CommunityJoinRequest") fail(site.errorCode, `X did not take the request: ${str(refused) || "no answer"}`, [`Run \`${BIN} communities view ${one.id}\` to see where you stand`]);
        return undefined;
      },
      read: async () => state(await findCommunity(one.id)),
      settle: true,
      check: `${BIN} communities view ${one.id}`,
      undo: asking ? noWayBack("X has no way to take a request back; the moderators see it") : BACK.join(one.id),
    };
  },
});

export const leave: Command = defineChange(api, {
  spec: { path: "communities leave", summary: "Leave a community", positionals: [COMMUNITY], notes: ["Your posts in it stay. Where a moderator decides you have to ask again to come back", `Undo: ${BACK.leave("<community>")}`], examples: [`${BIN} communities leave "Space people"`] },
  plan: async (parsed) => {
    const one = await readCommunity(parsed.positionals[0] ?? "");
    const out = one.role === "NonMember";
    if (!out && one.noLeave) fail(site.errorCode, `you cannot leave the ${naming(one)}: ${WHY[one.noLeave] ?? one.noLeave}`, ["Nothing was sent"]);
    return {
      target: naming(one),
      effect: "leave it",
      operation: "communities-leave",
      input: { body: variables("communityJoinButtonLeaveMutation", { communityId: one.id }) },
      done: `left ${one.name}`,
      first: state(one),
      noop: () => (out ? `you are not in it: ${standing(one)}` : undefined),
      read: async () => state(await findCommunity(one.id)),
      settle: true,
      check: `${BIN} communities view ${one.id}`,
      undo: BACK.leave(one.id),
    };
  },
});
