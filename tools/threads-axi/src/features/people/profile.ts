import { dict, dicts, head, isDict, moves, num, place, str, view, type Action, type Command, type Dict } from "axi-site-kit";
import { personTabs } from "../../around.ts";
import { ask as askShared } from "../../api.ts";
import { between, BIN, HOME, nodes } from "../../format.ts";
import { ofPerson, PERSON } from "../../refs.ts";
import { site } from "../../site.ts";
import { api, ask } from "./api.ts";

/** A profile: the head of its page, and what the dialog "About this profile" adds. */
export const pageOf = (name: string, tab = ""): string => `${HOME}/@${name}${tab}`;

/** The labels and values of "About this profile", as the site words them. */
function aboutLines(answer: Dict): string[] {
  const about = dict(answer.xth_about_this_profile);
  return Object.entries(about).flatMap(([key, value]) => (key !== "name" && isDict(value) && str(value.label) && str(value.value_text) ? [`${str(value.label)}: ${str(value.value_text)}`] : []));
}

export const read: Command = {
  spec: {
    path: "people view",
    screen: "item",
    summary: "A person: who they are, their numbers, and what is between you and them",
    positionals: [{ ...PERSON, required: false }],
    notes: ["Without a name: yourself"],
    examples: [`${BIN} people @openai`, `${BIN} people view me`],
  },
  run: async (parsed) => {
    const given = parsed.positionals[0] ?? "me";
    const { id, name, answer } = await ofPerson(given, async (one) => {
      const [profile, about, menu] = await Promise.all([askShared("person-id", { showLinkedIGStats: false, userID: one }), ask("people-about", { target_user_id: one }), given === "me" ? ({} as Dict) : ask("people-menu", { userID: one })]);
      const user = dict(profile.user);
      return { user: { ...user, friendship_status: { ...dict(dict(menu.user).friendship_status), ...dict(user.friendship_status) } } as Dict, about };
    });
    const { user, about } = answer;
    const state = dict(user.friendship_status);
    const me = api.client().user?.id === id || given === "me";
    const views = dict(user.text_post_app_public_views);
    const at = `@${str(user.username, name)}`;
    const either = (on: unknown, undo: [string, string], act: [string, string]): Action => {
      const [action, command] = on ? undo : act;
      return { action, command: `${BIN} people ${command} ${at}` };
    };
    const actions: Action[] = me
      ? [{ action: "write a post", command: `${BIN} write post --text "<text>"` }, { action: "read your drafts", command: `${BIN} drafts list` }]
      : [
          either(state.following || state.outgoing_request, [state.outgoing_request ? "take your request to follow back" : "stop following", "unfollow"], ["follow", "follow"]),
          ...(state.following ? [{ action: "be told about new posts", command: `${BIN} people bell ${at} --posts all` }] : []),
          { action: "write a message", command: `${BIN} messages send ${at} --text "<text>"` },
          either(state.muting, ["unmute", "unmute"], ["mute", "mute"]),
          either(state.is_restricted, ["lift the restriction", "unrestrict"], ["restrict", "restrict"]),
          either(state.blocking, ["unblock", "unblock"], ["block", "block"]),
          ...(state.followed_by ? [{ action: "remove as your follower", command: `${BIN} people remove-follower ${at}` }] : []),
        ];
    return {
      ...head(view(`${at}${me ? ", yourself" : ""}`), { page: pageOf(at.slice(1)), tabs: personTabs(at.slice(1), "Profile") }),
      person: {
        id: at,
        name: str(user.full_name) || "-",
        bio: str(user.biography) || "-",
        ...(dicts(user.bio_links).length ? { links: dicts(user.bio_links).map((link) => [str(link.title), str(link.url)].filter(Boolean).join(" ")) } : {}),
        followers: num(user.follower_count),
        ...(nodes(user.profile_tags).length ? { communities: nodes(user.profile_tags).map((one) => str(one.display_name)) } : {}),
        verified: user.is_verified ? "yes" : "no",
        private: user.text_post_app_is_private ? "yes: only accepted followers see the posts" : "no",
        ...(views.text_post_app_public_view_count ? { views: `${num(views.text_post_app_public_view_count)}${str(views.text_post_app_public_view_count_start_date_str) ? `, ${str(views.text_post_app_public_view_count_start_date_str)} to ${str(views.text_post_app_public_view_count_end_date_str)}` : ""}` } : {}),
        ...(aboutLines(about).length ? { about: aboutLines(about) } : {}),
        ...(me ? {} : { you: between(user) === "-" ? "you do not follow" : between(user) }),
      },
      ...place(site, at),
      ...moves(actions),
    };
  },
};
