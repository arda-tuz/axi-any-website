import { defineHandOver, dict, flagBool, flagString, handOver, head, isAxiError, plural, str, usage, view, type Command, type FlagSpec, type Group, type Output, type Parsed, type State, type Surroundings } from "axi-site-kit";
import { tabRow, X } from "../../around.ts";
import { defineChange, noWayBack, wayBack } from "../../change.ts";
import { compare, composer, COSTS, open, fillIn } from "../../composer.ts";
import { flat, when } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { readPost } from "../../one-post.ts";
import { settled } from "../../pace.ts";
import { COUNTING } from "../../post-text.ts";
import { naming as namingPost } from "../../post.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import { ABOUT, aboutOf, all, AT, changed, files, find, ID, listCommand, localTime, naming, posts, quoted, requestOf, stateOf, TEXTS, textsOf, timeOf, ZONE, type Kept, type Where } from "./kept.ts";

/**
 * Drafts and scheduled posts: list, make, change, delete. Nothing here posts by itself; X does, at the time of a scheduled post.
 * X refused to save a draft over HTTP, so `save` hands over to a browser. The other changes were never sent to X (after that
 * refusal no more writes were tried): they are sent once, read back, and hand over to a browser when X refuses them too.
 */
const BIN = "x-axi";
const SHORT = 100;
const around = (here: string): Surroundings => ({ page: `${X}/compose/post/unsent/${here === "Scheduled" ? "scheduled" : "drafts"}`, tabs: tabRow(here, [["Unsent posts", `${BIN} drafts`], ["Scheduled", `${BIN} drafts scheduled`]]) });
const FULL: FlagSpec = { name: "full", type: "boolean", desc: "Every word of every text" };
const THREAD_NOTE = "Of a thread X's list gives the first text and the number of posts, no more: keep the other texts yourself. X's page lists a thread draft but cannot open it";
const UNPROVEN = "X may refuse this from here, as it refuses a new draft. Then nothing has changed and the answer holds the steps for a browser";
const TEXT_NEEDED = "give the text: --text, --post for each post of a thread, or --text-file";
const PRIVATE_NOTE = "Only you see it; nobody is told";

const hints = ({ request, answersName }: Kept): string =>
  [
    str(request.in_reply_to_status_id) ? `answers ${answersName || "a post X no longer shows"} (post ${str(request.in_reply_to_status_id)})` : "",
    quoted(request) ? `quotes post ${quoted(request)}` : "",
    posts(request) > 1 ? `a thread of ${posts(request)}, this is the first` : "",
    files(request) ? plural(files(request), "file") : "",
  ].filter(Boolean).join(", ") || "-";
/** X makes an id out of the time of making. */
const madeAt = (id: string): string => (/^\d{15,}$/.test(id) ? when(Number((BigInt(id) >> 22n) + 1288834974657n)) : "-");
const text = (kept: Kept, full: boolean): string => flat(str(kept.request.status), full ? undefined : SHORT) || "(no text)";

const list: Command = {
  spec: { path: "drafts list", screen: "list", summary: "List the drafts: posts that were written and not posted", flags: [FULL], notes: [PRIVATE_NOTE, THREAD_NOTE, "`saved` is when it was first saved, in UTC"], examples: [`${BIN} drafts`, `${BIN} drafts --full`] },
  run: async (parsed) => {
    const full = flagBool(parsed, "full");
    const rows = await all("draft");
    return {
      ...head(view("your drafts", "newest first"), around("Unsent posts")),
      ...(rows.length ? { count: plural(rows.length, "draft"), open: `every word: \`${BIN} drafts --full\`; change one \`${BIN} drafts edit <id> --text '<text>'\`, post it at a time \`${BIN} drafts schedule --at "<YYYY-MM-DD HH:MM>" --text '<text>'\`, delete it \`${BIN} drafts delete <id>\``, drafts: rows.map((kept): Output => ({ id: kept.id, saved: madeAt(kept.id), text: text(kept, full), about: hints(kept) })) } : { drafts: "0 drafts" }),
    };
  },
};

const listScheduled: Command = {
  spec: { path: "drafts scheduled", screen: "list", summary: "List the scheduled posts: X publishes each by itself at its time", flags: [FULL], notes: [PRIVATE_NOTE, THREAD_NOTE, "`at` is the clock of this computer, `utc` the same in UTC"], examples: [`${BIN} drafts scheduled`, `${BIN} drafts scheduled --full`] },
  run: async (parsed) => {
    const full = flagBool(parsed, "full");
    const rows = await all("scheduled post");
    return {
      ...head(view("your scheduled posts", "the next one first"), around("Scheduled")),
      ...(rows.length
        ? { count: plural(rows.length, "scheduled post"), zone: ZONE, open: `every word: \`${BIN} drafts scheduled --full\`; another time \`${BIN} drafts reschedule <id> --at "<YYYY-MM-DD HH:MM>"\`, take it back \`${BIN} drafts unschedule <id>\``, scheduled: rows.map((kept): Output => ({ id: kept.id, at: localTime(kept.at ?? 0).replace(/ \(.*/, ""), utc: when(kept.at), state: (kept.state ?? "").toLowerCase() || "-", text: text(kept, full), about: hints(kept) })) }
        : { scheduled: "0 scheduled posts" }),
      help: [`Run \`${BIN} drafts schedule --at "<YYYY-MM-DD HH:MM>" --text "<text>"\` to schedule one`],
    };
  },
};

/** Read the answered and the quoted post, so that a wrong id is found before anything is saved. */
async function aboutLines(about: { answers?: string; quotes?: string }): Promise<string> {
  const look = async (id: string): Promise<string> => namingPost(id, (await readPost((input) => api.call("drafts-post", input), id)).post);
  return [...(about.answers ? [`answers ${await look(about.answers)}`] : []), ...(about.quotes ? [`quotes ${await look(about.quotes)}`] : [])].map((line) => `, ${line}`).join("");
}
const readBack = async (where: Where, id: string): Promise<Kept | undefined> => (await all(where)).find((kept) => kept.id === id);
const same = (wanted: State) => (now: Kept | undefined): boolean => JSON.stringify(stateOf(now)) === JSON.stringify(wanted);

const account = async (): Promise<string> => `@${(api.client().user ?? (await site.hooks.whoami(api.client()))).name}`;
const LISTS = { draft: "https://x.com/compose/post/unsent/drafts", "scheduled post": "https://x.com/compose/post/unsent/scheduled" } as const;
const more = (texts: string[]): string[] => texts.slice(1).map((_, at) => `Press 'Add another post' (the plus) and paste text ${at + 2} of \`texts\` into the new empty box, unchanged`);
const given = (texts: string[]): Output => (texts.length > 1 ? { texts: texts.map((text, at) => ({ n: at + 1, text })) } : { text: texts[0] as string });
const inComposer = (texts: string[], filled: boolean): string[] => [texts.length > 1 ? compare(texts[0] as string, filled).replace("`text` above", "text 1 of `texts`") : compare(texts[0] as string, filled), ...more(texts)];
const composerFor = (texts: string[], { answers, quotes }: { answers?: string; quotes?: string }): { page: string; filled: boolean } => composer(texts[0] as string, { ...(answers ? { in_reply_to: answers } : {}), ...(quotes ? { quote_tweet_id: quotes } : {}) });
/** The page's schedule window takes a time by the clock of the browser. */
const setTime = (at: number): string => `Press 'Schedule post' (the calendar) in the row of small buttons, choose ${localTime(at)} by its lists for date and time, and confirm. Above the text it then says 'Will send on' with that date and time: compare it`;
const FINISH = "Press 'Schedule' once (the button that says 'Post' while no time is set: never press it while it says 'Post'). The window closes and a message says when it will be sent";

/** What X refuses over HTTP is not done; the steps for a browser follow at once. */
const orBrowser = (command: Command, steps: (parsed: Parsed) => Promise<{ about: Output; page: string; steps: (me: string) => string[]; readBack: string }>): Command => ({
  ...command,
  run: async (parsed) => {
    try {
      return await command.run(parsed);
    } catch (error) {
      if (!isAxiError(error) || !/^X (?:refused|turned) drafts-(?:put|delete|schedule|reschedule|unschedule)\b/.test(error.message)) throw error;
      const [way, me] = [await steps(parsed), await account()];
      return handOver({ because: `nothing changed: ${error.message}`, about: { as: me, ...way.about }, page: way.page, steps: way.steps(me), readBack: way.readBack, help: ["Do not send the command again: X refuses it from here"] });
    }
  },
});

const save = defineHandOver({
  spec: {
    path: "drafts save",
    needs: ["text"],
    summary: "Save a post, a thread, a comment or a quote as a draft: checks it and prints the exact steps for a browser, because X takes a draft from its own page only",
    flags: [...TEXTS, ...ABOUT],
    notes: [PRIVATE_NOTE, THREAD_NOTE, COUNTING],
    examples: [`${BIN} drafts save --text "Good morning"`, `${BIN} drafts save --post "First" --post "Second"`, `${BIN} drafts save --text "Thank you" --answers 1000000000000000001`],
  },
  plan: async (parsed) => {
    const texts = (await textsOf(parsed)) ?? usage(TEXT_NEEDED);
    const about = aboutOf(parsed);
    const lines = await aboutLines(about);
    const me = await account();
    // A text that came with the address counts as untouched: X closes the window without asking, and nothing is saved.
    const { page, filled } = composerFor(["", ...texts.slice(1)], about);
    return {
      because: "not saved: X takes a draft from its own page only",
      about: { as: me, ...(lines ? { about: lines.slice(2) } : {}), ...given(texts) },
      page,
      steps: [...open(page, me), ...inComposer(texts, filled), "Do not press 'Post'. Close the window with the X in its corner: it asks 'Save post?'. Press 'Save' ('Discard' throws the text away)", COSTS],
      recipe: [...fillIn({ page, filled, drafts: texts.map((text) => ({ text })) as [{ text: string }] }), { press: "Close", within: "[role=dialog]", has: texts.at(-1) as string, why: "Closes the composer, which asks whether to save" }, { press: "Save", within: "[role=alertdialog],[role=dialog]", has: "Save post?", why: "Saves the text as a draft" }, { gone: "[role=alertdialog],[role=dialog]" }],
      readBack: `${BIN} drafts --full`,
      help: ["The text then stands at the top of `read_back`"],
    };
  },
});

const UNSCHEDULE = (id: string): string => wayBack(`${BIN} drafts unschedule ${id}`, `${LISTS["scheduled post"]}, 'Edit', the post, 'Delete'`);
const schedule: Command = orBrowser(
  defineChange(api, {
    spec: {
      path: "drafts schedule",
      needs: ["at", "text"],
      summary: "Let X publish a post, a thread, a comment or a quote by itself at a given time",
      flags: [AT, ...TEXTS, ...ABOUT],
      notes: ["At that time everybody can read it, without another question", `Undo: ${UNSCHEDULE("<id>")}`, UNPROVEN, "Text only: pictures and videos are added on the page. A scheduled post has no poll and no limit on who can reply", COUNTING],
      examples: [`${BIN} drafts schedule --at "2027-01-05 09:30" --text "Good morning"`],
    },
    plan: async (parsed) => {
      const at = timeOf(flagString(parsed, "at") ?? usage("say when: --at '<YYYY-MM-DD HH:MM>'"));
      const texts = (await textsOf(parsed)) ?? usage(TEXT_NEEDED);
      const about = aboutOf(parsed);
      const request = requestOf(texts, about);
      const lines = await aboutLines(about);
      let id = "";
      return {
        target: "your scheduled posts",
        effect: `let X post on ${localTime(at)}, ${when(at)} UTC: ${flat(texts[0] as string, 200)}${texts.length > 1 ? `, a thread of ${texts.length}` : ""}${lines}`,
        undo: UNSCHEDULE("<id>"),
        operation: "drafts-schedule",
        input: { body: variables("scheduleTweetCreateMutation", { post_tweet_request: request, execute_at: Math.floor(at / 1000) }) },
        done: `scheduled: X posts it on ${localTime(at)}`,
        sets: stateOf({ id: "", request, answersName: "", at }),
        first: {},
        // The answer names the new one; only the list proves that X keeps it.
        after: (answer) => void (id = str(dict(dict(answer).scheduledtweet_v2_insert).rest_id)),
        // `settle` cannot tell that a new item is not there yet, so the waiting is done here.
        read: async () => {
          const made = id ? await settled(() => readBack("scheduled post", id), (now) => now !== undefined) : undefined;
          return made ? { id, ...stateOf(made) } : {};
        },
        check: listCommand("scheduled post"),
        help: [`\`${listCommand("scheduled post")}\` gives its id`],
      };
    },
  }),
  async (parsed) => {
    const at = timeOf(flagString(parsed, "at") ?? "");
    const texts = (await textsOf(parsed)) ?? usage(TEXT_NEEDED);
    const { page, filled } = composerFor(texts, aboutOf(parsed));
    return { about: { at: localTime(at), ...given(texts) }, page, steps: (me) => [...open(page, me), ...inComposer(texts, filled), setTime(at), FINISH, COSTS], readBack: `${BIN} drafts scheduled --full` };
  },
);

/** `drafts edit` and `drafts reschedule`. */
const change = (where: Where, spec: { path: string; summary: string; notes: string[]; examples: string[] }): Command =>
  orBrowser(defineChange(api, {
    spec: { ...spec, positionals: [ID], flags: [...(where === "draft" ? [] : [{ ...AT, desc: `The new time. ${AT.desc}` }]), ...TEXTS] },
    plan: async (parsed) => {
      const given = flagString(parsed, "at");
      const newTime = given === undefined ? undefined : timeOf(given);
      const texts = await textsOf(parsed);
      if (!texts && newTime === undefined) usage(`nothing to change: give ${where === "draft" ? "" : "--at, or "}the text with --text, --post or --text-file`);
      const kept = await find(where, parsed.positionals[0] ?? "");
      const request = changed(where, kept, texts);
      const at = newTime ?? kept.at;
      if (where !== "draft" && (at as number) <= Date.now()) usage(`its time, ${localTime(at as number)}, is past: give a new one with --at`);
      const wanted = stateOf({ ...kept, request, ...(at === undefined ? {} : { at }) });
      // The further texts of a thread cannot be compared, so a thread is always sent.
      const nothing = posts(request) === 1 && same(wanted)(kept);
      return {
        target: naming(where, kept),
        effect: `make it ${JSON.stringify(wanted)}`,
        operation: where === "draft" ? "drafts-put" : "drafts-reschedule",
        input: { body: where === "draft" ? variables("saveDraftTweetUpdateMutation", { draft_tweet_id: kept.id, post_tweet_request: request }) : variables("scheduleTweetUpdateMutation", { scheduled_tweet_id: kept.id, post_tweet_request: request, execute_at: Math.floor((at as number) / 1000) }) },
        done: `changed the ${where}`,
        sets: wanted,
        first: stateOf(kept),
        noop: () => (nothing ? `the ${where} is like that already` : undefined),
        // When only a further text of a thread changes, no read can prove it: then X's word is all there is.
        ...(same(wanted)(kept) && !nothing ? {} : { read: async () => stateOf(await readBack(where, kept.id)), settle: true as const }),
        check: listCommand(where),
      };
    },
  }), async (parsed) => {
    const time = flagString(parsed, "at");
    const [texts, kept] = [await textsOf(parsed), await find(where, parsed.positionals[0] ?? "")];
    return {
      about: { target: naming(where, kept), ...(texts ? given(texts) : {}), ...(time ? { at: localTime(timeOf(time)) } : {}) },
      page: LISTS[where],
      steps: (me) => [
        `Open ${LISTS[where]} in a browser that is signed in to X as ${me}. A window lists the ${where}s`,
        `Press the ${where} of \`target\`: it opens in the composer`,
        ...(texts ? [`Replace its text by \`${texts.length > 1 ? "texts" : "text"}\` above${texts.length > 1 ? ", box by box" : ""}`] : []),
        ...(where === "draft" ? ["Do not press 'Post'. Close the window with the X in its corner and press 'Save' when it asks 'Save post?'"] : [...(time ? [setTime(timeOf(time))] : []), FINISH]),
        COSTS,
      ],
      readBack: `${listCommand(where)} --full`,
    };
  });

/** `drafts delete` and `drafts unschedule`. */
const drop = (where: Where, spec: { path: string; summary: string; examples: string[] }): Command =>
  orBrowser(defineChange(api, {
    spec: { ...spec, positionals: [ID], notes: ["There is no undo; the result prints the text that was deleted", UNPROVEN] },
    plan: async (parsed) => {
      const kept = await find(where, parsed.positionals[0] ?? "");
      const what = naming(where, kept, 1000);
      return {
        target: what,
        undo: noWayBack("X keeps nothing of it; the text stands in `target`"),
        effect: where === "draft" ? "delete it for good" : "delete it for good; X does not post it",
        operation: where === "draft" ? "drafts-delete" : "drafts-unschedule",
        input: { body: where === "draft" ? variables("deleteDraftTweetsMutation", { draft_tweet_ids: [kept.id] }) : variables("deleteScheduledTweetMutation", { scheduled_tweet_id: kept.id }) },
        done: where === "draft" ? "deleted the draft" : "deleted the scheduled post: X does not post it",
        first: { [where === "draft" ? "draft" : "scheduled"]: "there" },
        sets: { [where === "draft" ? "draft" : "scheduled"]: "gone" },
        read: async () => ({ [where === "draft" ? "draft" : "scheduled"]: (await readBack(where, kept.id)) ? "there" : "gone" }),
        settle: true,
        check: listCommand(where),
      };
    },
  }), async (parsed) => {
    const kept = await find(where, parsed.positionals[0] ?? "");
    return {
      about: { target: naming(where, kept, 1000) },
      page: LISTS[where],
      steps: (me) => [
        `Open ${LISTS[where]} in a browser that is signed in to X as ${me}. A window lists the ${where}s`,
        "Press 'Edit' at the top, then the box ('Select post') of the one in `target`, and of no other",
        "Press 'Delete' at the bottom. The question 'Discard unsent post' (one, not 'posts') comes: answer it with 'Delete'",
      ],
      readBack: listCommand(where),
    };
  });

const edit = change("draft", { path: "drafts edit", summary: "Give a draft another text; what it answers, quotes and shows stays", notes: [UNPROVEN, THREAD_NOTE, COUNTING], examples: [`${BIN} drafts edit 1000000000000000001 --text "Good evening"`] });
const remove = drop("draft", { path: "drafts delete", summary: "Delete a draft for good", examples: [`${BIN} drafts delete 1000000000000000001 --dry-run`, `${BIN} drafts delete 1000000000000000001`] });
const reschedule = change("scheduled post", { path: "drafts reschedule", summary: "Change the time or the text of a scheduled post; what you do not name stays", notes: [UNPROVEN, THREAD_NOTE, COUNTING], examples: [`${BIN} drafts reschedule 1000000000000000001 --at "2027-01-06 09:30"`, `${BIN} drafts reschedule 1000000000000000001 --text "Good evening"`] });
const unschedule = drop("scheduled post", { path: "drafts unschedule", summary: "Delete a scheduled post, so that X does not publish it", examples: [`${BIN} drafts unschedule 1000000000000000001`] });

const group: Group = {
  name: "drafts",
  summary: "Drafts and scheduled posts: list, save, schedule, change and delete them",
  subcommands: { list, save, edit, delete: remove, scheduled: listScheduled, schedule, reschedule, unschedule },
  fallback: "list",
};
export default group;
