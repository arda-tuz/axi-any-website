import { dict, dicts, head, moves, num, place, plural, str, usage, view, type Command, type Dict, type Output, type State } from "axi-site-kit";
import { profileTabs, profileUrl } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { bioOf, decode, handle, tally } from "../../format.ts";
import { handleOf, PERSON, readUser } from "../../person.ts";
import { site } from "../../site.ts";
import { variables } from "../../graphql.ts";
import { api, known, readAbout } from "./api.ts";

/** The head of a profile: who it is, how the owner's account stands to it, follow and unfollow. */
const BIN = "x-axi";

const day = (ms: unknown): string => (Number(ms) ? new Date(Number(ms)).toISOString().slice(0, 10) : "");
/** Members without a value are left out: a profile rarely has all of them. */
const filled = (fields: Record<string, unknown>): Output => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== "" && value !== undefined)) as Output;

function verified(user: Dict): string {
  const mark = dict(user.verification);
  const type = str(mark.verified_type);
  const since = day(dict(dict(user.verification_info).reason).verified_since_msec);
  if (!type && mark.is_blue_verified !== true) return "no";
  return `${type ? type.toLowerCase() : "blue"}${since ? `, since ${since}` : ""}`;
}

/** The organisation whose badge the account carries, and what X or the account says about its kind. */
const labels = (user: Dict): string =>
  [str(dict(dict(user.identity_profile_labels_highlighted_label).label).description) || str(dict(dict(user.affiliates_highlighted_label).label).description), /^(?:None)?$/.test(str(user.parody_commentary_fan_label)) ? "" : `${str(user.parody_commentary_fan_label).toLowerCase()} account`, user.possibly_sensitive === true ? "possibly sensitive" : ""].filter(Boolean).join(", ");

function born(user: Dict): string {
  const date = dict(dict(user.legacy_extended_profile).birthdate);
  if (!num(date.day) || !num(date.month)) return "";
  const two = (n: unknown): string => String(num(n)).padStart(2, "0");
  const hidden = date.visibility === "Public" ? "" : ` (shown to: ${str(date.visibility)})`;
  return `${num(date.year) ? `${num(date.year)}-` : "--"}${two(date.month)}-${two(date.day)}${hidden}`;
}

export const follows = (user: Dict): string => (dict(user.relationship_perspectives).following === true ? "yes" : user.follow_request_sent === true ? "requested" : "no");

function standing(user: Dict): string {
  const relation = dict(user.relationship_perspectives);
  const state = follows(user);
  const parts = [state === "yes" ? "you follow this account" : state === "requested" ? "your follow request is waiting" : "you do not follow this account", relation.followed_by === true ? "it follows you" : "it does not follow you"];
  // X answers "no" to both switches of an account that is not followed: that says nothing.
  if (state === "yes" && dict(user.legacy).notifications === true) parts.push("its bell is on");
  if (state === "yes" && dict(user.legacy).want_retweets === false) parts.push("its reposts are hidden from your feeds");
  if (relation.muting === true) parts.push("you muted it");
  if (relation.blocking === true) parts.push("you blocked it");
  if (relation.blocked_by === true) parts.push("it blocked you");
  return parts.join(", ");
}

/** The page draws its Message button for everybody who did not block the owner; only this says whether a message would be taken. X's Chat answers the same. */
function mailbox(user: Dict): string {
  if (dict(user.relationship_perspectives).blocked_by === true) return "no: this account blocked you";
  return dict(user.legacy).can_dm === true ? "yes" : "no: its inbox is closed to you, even where the page draws a Message button";
}

export const profile: Command = {
  spec: {
    path: "people view",
    screen: "item",
    summary: "Open a profile: who it is, its numbers, who you follow that follows it, and how you stand to it",
    positionals: [PERSON],
    notes: ["Times are UTC. Reading a profile is not shown to its owner", "The numbers are X's own count: its Highlights can be 0 while the tab holds a post"],
    renamed: Object.fromEntries(["--limit", "--all", "--full", "--look", "--since", "--until"].map((flag) => [flag, `The posts are a command of their own: \`${BIN} people posts <@name> ${flag}\``])),
    examples: [`${BIN} people @sample_agency`, `${BIN} people https://x.com/sample_agency`, `${BIN} people me`],
  },
  run: async (parsed) => {
    const given = parsed.positionals[0] ?? "";
    const name = await handleOf(given);
    const own = name.toLowerCase() === (api.client().user?.name ?? "").toLowerCase();
    const [user, mutual] = await Promise.all([readUser(name), own ? undefined : known(name).catch((error: Error) => error)]);
    const entities = dict(dict(user.profile_bio).entities);
    const link = dicts(dict(entities.url).urls)[0];
    const counts = dict(user.tweet_counts);
    const relations = dict(user.relationship_counts);
    const at = handle(user);
    const locked = dict(user.privacy).protected === true;
    const highlights = Number(str(dict(user.highlights_info).highlighted_tweets) || 0);
    const state = follows(user);
    const [muted, blocked] = [dict(user.relationship_perspectives).muting === true, dict(user.relationship_perspectives).blocking === true];
    const closed = locked && state !== "yes" && !own;
    const others = mutual && !(mutual instanceof Error) ? mutual.total - mutual.names.length : 0;
    return {
      ...head(view(`profile of ${at}`), { page: profileUrl(at.slice(1)), tabs: profileTabs(at.slice(1), "Profile") }),
      person: filled({
        handle: at,
        name: str(dict(user.core).name),
        id: str(user.rest_id),
        url: `https://x.com/${at.slice(1)}`,
        bio: bioOf(user),
        location: decode(str(dict(user.location).location)),
        website: str(link?.expanded_url),
        born: born(user),
        joined: day(dict(user.core).created_at_ms),
        verified: verified(user),
        label: labels(user),
        category: dicts(dict(user.professional).category).map((c) => str(c.name)).join(", "),
        posts_visible: locked ? "only to approved followers" : "to everybody",
        followers: tally(relations.followers),
        following: tally(relations.following),
        ...(num(dict(user.business_account).affiliates_count) ? { affiliates: num(dict(user.business_account).affiliates_count) } : {}),
        posts: tally(counts.tweets),
        media: tally(counts.media_tweets),
        highlights,
      }),
      ...(own ? { you: "this is your own account" } : { you: standing(user) }),
      ...(mutual ? { followed_by_people_you_follow: mutual instanceof Error ? `not read: ${mutual.message}` : mutual.total ? `${mutual.names.join(", ")}${others > 0 ? ` and ${plural(others, "other")}` : ""}` : "nobody you follow" } : {}),
      ...(own ? {} : { can_message: mailbox(user) }),
      ...place(site, at),
      ...moves(
        [
          ...(own ? [] : state === "no" ? [{ action: "follow", command: `${BIN} people follow ${at}` }] : state === "yes" ? [{ action: "unfollow", command: `${BIN} people unfollow ${at}` }] : []),
          ...(closed ? [] : [
            { action: "read the posts", command: `${BIN} people posts ${at}` },
            { action: "search in the posts", command: `${BIN} search posts '<words>' --from ${at} --latest` },
            { action: "see who follows it", command: `${BIN} people followers ${at}` },
            { action: "see whom it follows", command: `${BIN} people following ${at}` },
          ]),
          { action: "see its lists", command: `${BIN} lists of ${at}` },
          ...(own ? [] : [
            ...(dict(user.legacy).can_dm === true ? [{ action: "write a message", command: `${BIN} messages reply ${at} --text '<text>'` }] : []),
            muted ? { action: "unmute", command: `${BIN} people unmute ${at}` } : { action: "mute", command: `${BIN} people mute ${at}` },
            blocked ? { action: "unblock", command: `${BIN} people unblock ${at}` } : { action: "block", command: `${BIN} people block ${at}` },
          ]),
          { action: "facts about the account", command: `${BIN} people about ${at}` },
        ],
        closed ? ["read the posts: the account shows them to approved followers only"] : [],
      ),
    };
  },
};

const NAMES: Record<string, string> = { account_based_in: "based_in", created_country: "created_in", source: "connected_via", affiliate_username: "affiliated_with" };

export const about: Command = {
  spec: {
    path: "people about",
    screen: "item",
    summary: "Show what X says about an account: when it joined, where it is based, how often its name changed, since when it is verified",
    positionals: [PERSON],
    notes: ["X does not give every fact for every account; what is missing here is missing on the page too"],
    examples: [`${BIN} people about @sample_agency`],
  },
  run: async (parsed) => {
    const user = await readAbout(await handleOf(parsed.positionals[0] ?? ""));
    const facts = dict(user.about_profile);
    const changes = dict(facts.username_changes);
    const changed = Number(changes.count ?? Number.NaN);
    const said = Object.fromEntries(Object.entries(NAMES).map(([key, name]) => [name, str(facts[key])]));
    const override = num(dict(dict(user.verification_info).reason).override_verified_year);
    return {
      ...head(view(`about the account ${handle(user)}`), { page: profileUrl(handle(user).slice(1), "about"), tabs: profileTabs(handle(user).slice(1), "About") }),
      about: filled({
        handle: handle(user),
        name: str(dict(user.core).name),
        id: str(user.rest_id),
        joined: day(dict(user.core).created_at_ms),
        ...said,
        ...(said.based_in && facts.location_accurate === false ? { based_in: `${said.based_in} (X: may not be accurate)` } : {}),
        name_changes: Number.isNaN(changed) ? "" : `${changed}${Number(changes.last_changed_at_msec) ? `, the last on ${day(changes.last_changed_at_msec)}` : ""}`,
        verified: `${verified(user)}${override ? ` (X says ${override < 0 ? `${-override} BC` : override})` : ""}`,
        identity_verified: dict(user.verification_info).is_identity_verified === true ? "yes" : "no",
        label: labels(user),
        posts_visible: dict(user.privacy).protected === true ? "only to approved followers" : "to everybody",
      }),
      ...moves([{ action: "back to the profile, with everything that can be done there", command: `${BIN} people ${handle(user)}` }]),
    };
  },
};

/** Read the state, change it only when it differs, and read it back until X shows it. */
function button(name: "follow" | "unfollow", summary: string, notes: string[]): Command {
  const on = name === "follow";
  return defineChange(api, {
    spec: { path: `people ${name}`, summary, positionals: [PERSON], notes, examples: [`${BIN} people ${name} @sample_agency`] },
    plan: async (parsed) => {
      const handleName = await handleOf(parsed.positionals[0] ?? "");
      const user = await readUser(handleName);
      if (str(user.rest_id) === api.client().user?.id || handleName.toLowerCase() === api.client().user?.name.toLowerCase()) usage(`${handle(user)} is your own account: it cannot ${name} itself`);
      const at = handle(user);
      const state = (now: Dict): State => ({ following: follows(now) });
      // A request that still waits is not a follow yet: X takes it back with an operation of its own.
      const waiting = !on && follows(user) === "requested";
      return {
        target: `${at} (${str(dict(user.core).name)})`,
        effect: on ? `follow ${at}` : waiting ? `take back your request to follow ${at}` : `stop following ${at}`,
        operation: on ? "people-follow" : waiting ? "people-cancel-request" : "people-unfollow",
        input: { body: waiting ? variables("cancelFollowRequestMutation", { userId: str(user.rest_id) }) : { user_id: str(user.rest_id) } },
        done: on ? (dict(user.privacy).protected === true ? `asked to follow ${at}` : `followed ${at}`) : waiting ? `took back the request to follow ${at}` : `unfollowed ${at}`,
        first: state(user),
        read: async (): Promise<State> => state(await readUser(handleName)),
        settle: true,
        noop: (before: State) =>
          on ? (before.following === "yes" ? `you follow ${at} already` : before.following === "requested" ? `your request to follow ${at} is waiting already` : undefined)
          : before.following === "no" ? `you do not follow ${at}`
          : undefined,
        check: `${BIN} people ${at}`,
        ...(!on && !waiting && dict(user.privacy).protected === true ? { undo: `\`${BIN} people follow ${at}\` only asks: ${at} has protected posts and has to approve you again` } : {}),
        help: [`Undo: \`${BIN} people ${on ? "unfollow" : "follow"} ${at}\``],
      };
    },
  });
}

export const follow = button("follow", "Follow a person", ["The person is told of it. X allows 15 of these in 15 minutes", "An account with protected posts gets a request instead (`following: requested`)"]);
export const unfollow = button("unfollow", "Stop following a person, or take back a request that is still waiting", ["The person is not told. A protected account has to approve you again afterwards"]);
