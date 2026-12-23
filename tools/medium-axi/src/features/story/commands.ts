import { flagBool, flagInt, flagString, fullHint, handOver, head, moves as nextMoves, truncate, usage, type Command, type Group, type PositionalSpec } from "axi-site-kit";
import { api } from "../../api.ts";
import { does, fromMenu, MENU, moves, shows } from "../../by-page.ts";
import { storyRef, type StoryRef } from "../../refs.ts";
import { readFeed, storyText } from "../../rss.ts";
import { TEXT_FLAGS, textOf } from "../../text-input.ts";

const STORY_ARG: PositionalSpec = { name: "story", desc: "Its link, or `<owner>/<id>` as the lists print it", required: true };
const EXAMPLE = "@Medium/0a1b2c3d4e5f";
const ref = (positionals: string[]): StoryRef => storyRef(positionals[0] as string);
const named = (positionals: string[]): string => `the story ${ref(positionals).id}`;
const RESPONSES = "[role=dialog]";
const openResponses = { press: "responses", why: "Opens the responses" } as const;
/** The panel draws its list, throws it away 0.4 s later and draws it again: what was opened in between is lost. */
const settled = (name: string, near: string) => ({ there: name, within: RESPONSES, near, still: 1500 }) as const;

const view: Command = {
  spec: {
    path: "story view", summary: "Read a story: from the feed when it holds all of it, else through the browser", positionals: [STORY_ARG],
    flags: [{ name: "full", type: "boolean", desc: "All of the text" }, { name: "page", type: "boolean", desc: "Through the browser in any case: with claps and what surrounds it" }],
    examples: [`medium-axi story view ${EXAMPLE}`, `medium-axi story view https://medium.com/@Medium/a-story-0a1b2c3d4e5f --full`],
    notes: ["A feed holds the ten newest stories of its writer or publication, member stories as their start only. For any other story the command prints the call for the browser, whose answer is the text (exit code 1, `code: NEEDS_BROWSER`)"],
    screen: "item",
  },
  run: async (parsed) => {
    const wanted = ref(parsed.positionals);
    // A feed that is not there says nothing about the story: its page may be.
    const xml = wanted.feed && !flagBool(parsed, "page") ? await api.call(wanted.feed.operation, wanted.feed.input).then(String, () => "") : "";
    const story = readFeed(xml).stories.find((one) => one.id === wanted.id);
    if (!story || story.partial)
      return handOver({
        because: story ? "the feed holds only the start of this story: the whole text is on its page, which Medium shows to a browser only" : `not read here: ${flagBool(parsed, "page") ? "the page was asked for" : wanted.feed ? "this story is not among the newest of its feed" : "this address does not say in which feed the story stands"}, and Medium shows its page to a browser only`,
        target: named(parsed.positionals),
        about: story ? { title: story.title, author: story.author, published: story.published, start: storyText(story) } : {},
        page: wanted.page,
        steps: ["Open `page` in the browser that is signed in to Medium", "Read the text of the page. A member story ends early for a reader who is no member"],
        help: [`Opening it puts the story on top of the owner's reading history. Out again: \`medium-axi library forget ${parsed.positionals[0]}\``, ...moves(wanted.page)],
        recipe: [{ open: wanted.page }, { there: "responses" }, { text: 60_000 }],
      });
    const text = truncate(storyText(story), flagBool(parsed, "full") ? Number.MAX_SAFE_INTEGER : 4000);
    const id = parsed.positionals[0] as string;
    return {
      ...head("one story", { page: story.link }),
      story: { id: story.id, title: story.title, author: story.author, published: story.published, updated: story.updated, topics: story.topics.join(", "), text: text.text },
      ...nextMoves([
        { action: "see the responses", command: `medium-axi story responses ${id}` },
        { action: "clap", command: `medium-axi story clap ${id}` },
        { action: "answer it", command: `medium-axi story respond ${id} --text "<text>"` },
        { action: "save it", command: `medium-axi story save ${id}` },
        { action: "repost it", command: `medium-axi story repost ${id}` },
      ]),
      help: text.truncated ? [fullHint(`medium-axi story view ${id} --full`, "text", text.total)] : [],
    };
  },
};
const menu = (path: string, summary: string, item: string, help?: string): Command =>
  does({
    path, summary, positionals: [STORY_ARG], examples: [`medium-axi ${path} ${EXAMPLE}`],
    plan: ({ positionals }) => ({
      target: named(positionals), page: ref(positionals).page,
      steps: ["Press 'More options' (three dots) beside the story's buttons", `Press '${item}'`],
      recipe: [...fromMenu(item, summary), { gone: MENU }],
      readBack: `medium-axi story view ${positionals[0]} --page`,
      ...(help ? { help: [help.replaceAll("<story>", positionals[0] as string)] } : {}),
    }),
  });
const LISTS = "[data-testid=floating-popover-surface]";

export default {
  name: "story",
  summary: "One story: read it, its responses, clap, answer, save, repost",
  kind: "read",
  fallback: "view",
  subcommands: {
    view,
    responses: shows({
      path: "story responses", summary: "The responses to a story, and what was answered to them", positionals: [STORY_ARG], flags: [{ name: "replies", type: "boolean", desc: "Open the answers below every response too; Medium itself opens a few" }], examples: [`medium-axi story responses ${EXAMPLE} --limit 20`, `medium-axi story responses ${EXAMPLE} --replies`], limit: 20,
      plan: (parsed) => ({ page: ref(parsed.positionals).page, first: [openResponses], steps: ["Press the button with the speech bubble ('responses')"], holds: "<id> | writer | date | text | number of replies that are closed; `>` in front: an answer to the nearest row above with one `>` less; `0 rows` when nobody answered", rows: { rows: `${RESPONSES} a[href*='source=responses']:has(p)`, around: true, id: /[-/]([0-9a-f]{10,12})$/, icons: true, nested: true, more: flagBool(parsed, "replies") ? /^(See all responses|\d+ repl(y|ies)|Show \d+ more repl(y|ies))$/ : /^See all responses$/ } }),
    }),
    clap: does({
      path: "story clap", summary: "Clap for a story, once or up to 50 times", positionals: [STORY_ARG], flags: [{ name: "times", type: "int", value: "<1-50>", desc: "So many claps", default: 1 }], examples: [`medium-axi story clap ${EXAMPLE}`, `medium-axi story clap ${EXAMPLE} --times 5`],
      plan: (parsed) => {
        const times = flagInt(parsed, "times") ?? 1;
        if (times < 1 || times > 50) usage("Medium takes 1 to 50 claps of one reader for a story");
        return {
          target: named(parsed.positionals), about: { claps: times }, page: ref(parsed.positionals).page,
          steps: [`Press the clapping hands ${times === 1 ? "once" : `${times} times`}`, "The menu 'More options' then has the line 'Undo claps'"],
          recipe: [{ press: /^$/, within: ":has(>[data-testid=headerClapButton])", mouse: times, why: "Claps" }, { press: "More options", within: ":has(>[data-testid=headerStoryOptionsButton])", why: "Opens the menu, which shows that it counts" }, { there: "Undo claps", within: MENU }],
          readBack: `medium-axi story view ${parsed.positionals[0]} --page`, help: [`Take them back: \`medium-axi story unclap ${parsed.positionals[0]}\``],
        };
      },
    }),
    unclap: menu("story unclap", "Take all own claps for a story back", "Undo claps"),
    respond: does({
      path: "story respond", summary: "Answer a story, or a response to it, in public", positionals: [STORY_ARG], flags: [...TEXT_FLAGS, { name: "to", type: "string", value: "<words>", desc: "Answer a response instead: words that stand in this response only" }], needs: ["text"], examples: [`medium-axi story respond ${EXAMPLE} --text "Thank you, this helped"`, `medium-axi story respond ${EXAMPLE} --to "half of it is missing" --text "Which half?"`],
      plan: (parsed) => {
        const text = textOf(parsed);
        const to = flagString(parsed, "to");
        const readBack = `medium-axi story responses ${parsed.positionals[0]}`;
        const help = [`Delete it: \`medium-axi story delete-response ${parsed.positionals[0]} --text "<its first words>"\``];
        if (to)
          return {
            target: `an answer to the response '${to}' under ${named(parsed.positionals)}, seen by everybody`, about: { text }, page: ref(parsed.positionals).page,
            steps: ["Press the speech bubble ('responses')", `Find the response with the words '${to}' and press 'Reply' below it: a box 'Replying to <name>' opens there`, "Put the printed `text` into this box, unchanged", "Press the 'Respond' below this box once"],
            recipe: [openResponses, settled("Reply", to), { press: "Reply", within: RESPONSES, near: to, why: "Opens the box below the response" }, { fill: /^Replying to/, text, within: RESPONSES }, { press: "Respond", within: RESPONSES, has: text, why: "Publishes the answer" }, { link: /\/[^/?]*[0-9a-f]{10,12}(\?|$)/, within: RESPONSES, has: text }],
            readBack, help,
          };
        return {
          target: `a response under ${named(parsed.positionals)}, seen by everybody`, about: { text }, page: ref(parsed.positionals).page,
          steps: ["Press the speech bubble ('responses')", "Put the printed `text` into 'What are your thoughts?', unchanged", "Press 'Respond' once. The response then stands on top of the list"],
          recipe: [openResponses, { fill: /^/, text, within: RESPONSES }, { press: "Respond", within: RESPONSES, has: text, why: "Publishes the response" }, { link: /\/[^/?]*[0-9a-f]{10,12}(\?|$)/, within: RESPONSES, has: text }],
          readBack, help,
        };
      },
    }),
    "delete-response": does({
      path: "story delete-response", summary: "Delete an own response for good", positionals: [STORY_ARG], flags: [{ name: "text", type: "string", value: "<words>", desc: "Words that stand in this response only", required: true }], examples: [`medium-axi story delete-response ${EXAMPLE} --text "Thank you, this helped"`],
      plan: (parsed) => {
        const words = flagString(parsed, "text") as string;
        return {
          target: `the own response '${words}' under ${named(parsed.positionals)}`, page: ref(parsed.positionals).page,
          steps: ["Press the speech bubble ('responses')", `Find the own response with the words '${words}' (it is marked 'You') and press its three dots ('Response options')`, "Press 'Delete response', then 'Delete Response' in the question that follows"],
          recipe: [openResponses, settled("Response options", words), { press: "Response options", within: RESPONSES, near: words, why: "Opens the menu of the response" }, { press: "Delete response", why: "Asks to delete it" }, { press: "Delete Response", within: RESPONSES, why: "Deletes the response for good" }, { ends: words, within: RESPONSES }],
          readBack: `medium-axi story responses ${parsed.positionals[0]}`,
        };
      },
    }),
    save: does({
      path: "story save", summary: "Save a story to the reading list or to another list", positionals: [STORY_ARG], flags: [{ name: "list", type: "string", value: "<name>", desc: "The name of the owner's list", default: "Reading list" }, { name: "only", type: "boolean", desc: "With --list: take it out of the reading list, where Medium puts every newly saved story" }], examples: [`medium-axi story save ${EXAMPLE}`, `medium-axi story save ${EXAMPLE} --list "Agents" --only`],
      plan: (parsed) => {
        const list = flagString(parsed, "list") ?? "Reading list";
        const only = flagBool(parsed, "only") && list !== "Reading list";
        return {
          target: `${named(parsed.positionals)}, into the list '${list}'${list === "Reading list" ? "" : only ? " only" : "; a story that was in no list yet goes into 'Reading list' as well (not with --only)"}`, page: ref(parsed.positionals).page,
          steps: ["Press the bookmark. A story that was not saved is in 'Reading list' at once, and the owner's lists open with a box for each", `Tick '${list}' if it is not ticked`, ...(only ? ["Untick 'Reading list'"] : [])],
          recipe: [{ press: "Add to list bookmark button", within: ":has(>[data-testid=headerBookmarkButton])", why: "Saves the story and opens the lists" }, { there: "Create new list", within: LISTS }, { tick: list, on: true, within: LISTS }, ...(only ? [{ tick: "Reading list", on: false, within: LISTS } as const] : [])],
          readBack: "medium-axi library lists", help: [`Take it out: \`medium-axi story unsave ${parsed.positionals[0]} --list "${list}"\``, ...(list === "Reading list" || only ? [] : [`Out of 'Reading list' too, when it was not there before: \`medium-axi story unsave ${parsed.positionals[0]}\``])],
        };
      },
    }),
    unsave: does({
      path: "story unsave", summary: "Take a story out of the reading list or of another list", positionals: [STORY_ARG], flags: [{ name: "list", type: "string", value: "<name>", desc: "The name of the owner's list", default: "Reading list" }], examples: [`medium-axi story unsave ${EXAMPLE}`],
      plan: (parsed) => {
        const list = flagString(parsed, "list") ?? "Reading list";
        return {
          target: `${named(parsed.positionals)}, out of the list '${list}'`, page: ref(parsed.positionals).page,
          steps: ["Press the bookmark: the owner's lists open with a box for each", `Untick '${list}'`],
          recipe: [{ press: "Add to list bookmark button", within: ":has(>[data-testid=headerBookmarkButton])", why: "Opens the lists" }, { there: "Create new list", within: LISTS }, { tick: list, on: false, within: LISTS }],
          readBack: "medium-axi library lists",
        };
      },
    }),
    repost: does({
      path: "story repost", summary: "Show a story to the owner's followers, with a note if wanted", positionals: [STORY_ARG], flags: [{ name: "note", type: "string", value: "<text>", desc: "The owner's words above it" }], examples: [`medium-axi story repost ${EXAMPLE}`],
      plan: (parsed) => {
        const note = flagString(parsed, "note");
        return {
          target: `${named(parsed.positionals)}, on the owner's profile`, ...(note ? { about: { note } } : {}), page: ref(parsed.positionals).page,
          steps: ["Press the two arrows ('Repost')", note ? "Press 'Repost with a note', put the printed `note` into the box, press 'Repost'" : "Press 'Repost' in the menu"],
          recipe: note ? [{ press: "Repost", why: "Opens the menu" }, { press: "Repost with a note", within: "[role=menu]", why: "Opens the window for the note" }, { fill: "Repost note", text: note, within: "[role=dialog][aria-modal=true]" }, { press: /^(Repost|Save)$/, within: "[role=dialog][aria-modal=true]", has: note, why: "Reposts the story with the note" }, { there: "Repost options" }] : [{ press: "Repost", why: "Opens the menu" }, { press: "Repost", within: "[role=menu]", why: "Reposts the story" }, { there: "Repost options" }],
          readBack: "medium-axi people reposts @<own name>", help: [`Take it back: \`medium-axi story unrepost ${parsed.positionals[0]}\``],
        };
      },
    }),
    unrepost: does({
      path: "story unrepost", summary: "Take a repost back", positionals: [STORY_ARG], examples: [`medium-axi story unrepost ${EXAMPLE}`],
      plan: ({ positionals }) => ({
        target: `the own repost of ${named(positionals)}`, page: ref(positionals).page, steps: ["Press the two arrows ('Repost options')", "Press 'Undo repost'"],
        recipe: [{ press: "Repost options", why: "Opens the menu" }, { press: "Undo repost", within: "[role=menu]", why: "Takes the repost back" }, { there: "Repost" }],
        readBack: "medium-axi people reposts @<own name>",
      }),
    }),
    less: menu("story less", "Tell Medium to show less like this story", "Show less like this"),
    "mute-topics": menu("story mute-topics", "See less on the topics of a story", "Mute topics"),
    "mute-pub": menu("story mute-pub", "See no stories of the publication of a story any more", "Mute publication", "Take it back: `medium-axi story unmute-pub <story>`"),
    "unmute-pub": menu("story unmute-pub", "See the stories of the publication of a story again", "Unmute publication"),
  },
} satisfies Group;
