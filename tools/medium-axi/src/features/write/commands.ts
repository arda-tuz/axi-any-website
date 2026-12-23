import { flagBool, flagList, flagString, usage, type Act, type Group, type Output, type Parsed, type PositionalSpec } from "axi-site-kit";
import { does, shows } from "../../by-page.ts";
import { losses, toHtml } from "../../markup.ts";
import { storyRef } from "../../refs.ts";
import { TEXT_FLAGS, textOf } from "../../text-input.ts";

const STORY_ARG: PositionalSpec = { name: "story", desc: "The owner's own story or draft: its link or its id", required: true };
const TABS: Record<string, string> = { drafts: "", scheduled: "?tab=posts-scheduled&view=table", published: "?tab=posts-published", unlisted: "?tab=posts-unlisted", submissions: "?tab=submissions-outbox" };
const id = (positionals: string[]): string => storyRef(positionals[0] as string).id;
const edit = (story: string): string => `https://medium.com/p/${story}/edit`;
const EDITOR = "[role=textbox]";
const CONFIRM = "[role=dialog][aria-modal=true]";
const TITLE = { name: "title", type: "string", value: "<text>", desc: "The title" } as const;
const SAVED: Act = { shows: "Saved" };

/** Title and text as the editor gets them, and what is lost on the way. */
function written(parsed: Parsed): { title: string; html: string; about: Output } {
  const [title, text] = [flagString(parsed, "title")?.trim() ?? "", textOf(parsed)];
  if (!title) usage("the title is empty");
  const lost = losses(text);
  return { title, html: toHtml(text, title), about: lost.length ? { changed: lost } : {} };
}
/** The two choices the page before publishing has, for now and for later. */
const TOPIC_FLAG = { name: "topic", type: "list", value: "<topic,..>", desc: "Up to five topics" } as const;
const QUIET_FLAG = { name: "quiet", type: "boolean", desc: "Send no e-mail to the subscribers; Medium has 'Notify your subscribers' ticked" } as const;
function choices(parsed: Parsed): { mail: string; steps: string[]; recipe: Act[] } {
  const [topics, quiet] = [flagList(parsed, "topic"), flagBool(parsed, "quiet")];
  if (topics.length > 5) usage("Medium takes up to five topics");
  return {
    mail: quiet ? "" : ", with an e-mail to the subscribers",
    steps: [...topics.map((topic) => `Type '${topic}' into 'Add a topic...' and press it in the list that opens`), ...(quiet ? ["Untick 'Notify your subscribers'"] : [])],
    recipe: [
      ...topics.flatMap((topic): Act[] => [{ type: topic, into: /^Add (a|more) topic/ }, { press: new RegExp(`^${topic.replace(/[^\p{L}\d]+/gu, "\\W+")}( \\(|$)`, "iu"), within: "[role=listbox]", why: `Takes the topic ${topic}` }]),
      ...(quiet ? [{ tick: /^Notify your subscribers/, on: false } as const] : []),
    ],
  };
}

export default {
  name: "write",
  summary: "The owner's own stories: drafts, writing, publishing, deleting, numbers",
  kind: "read",
  fallback: "list",
  subcommands: {
    list: shows({
      path: "write list", summary: "The owner's stories by state", flags: [{ name: "tab", type: "string", choices: Object.keys(TABS), desc: "Which ones", default: "drafts" }], examples: ["medium-axi write list", "medium-axi write list --tab published"], limit: 30,
      plan: (parsed) => ({ page: `https://medium.com/me/stories${TABS[flagString(parsed, "tab") ?? "drafts"]}`, holds: "<id> | title | subtitle | length | when; `0 rows` when there is none", rows: { rows: "a[href*='/edit'],a[href*='/@']", around: true, id: /(?:\/p\/|-)([0-9a-f]{10,12})(?:\/edit)?$/, icons: true } }),
    }),
    new: does({
      path: "write new", summary: "Write a draft from Markdown; nothing is published", flags: [{ ...TITLE, required: true }, ...TEXT_FLAGS], needs: ["text"], examples: ['medium-axi write new --title "What I learned" --text-file story.md'],
      notes: ["Markdown: headings, lists, quotes, code, links, bold, italic, rules, and pictures by their address on the web. What Medium has no form for (tables, nested lists) is said in `changed`"],
      plan: (parsed) => {
        const { title, html, about } = written(parsed);
        return {
          target: `a new draft '${title}'`, about, page: "https://medium.com/new-story", steps: ["Write the title into 'Title' and the text below it", "Wait for 'Saved' beside 'Draft'; the address then holds the id of the draft"],
          recipe: [{ paste: html, into: EDITOR }, { address: "/edit" }], readBack: "medium-axi write list", help: ["Publish it: `medium-axi write publish <id>`", "Delete it: `medium-axi write delete <id>`"],
        };
      },
    }),
    edit: does({
      path: "write edit", summary: "Replace the title and the whole text of an own draft or story", positionals: [STORY_ARG], flags: [{ ...TITLE, required: true }, ...TEXT_FLAGS], needs: ["text"], examples: ['medium-axi write edit 0a1b2c3d4e5f --title "What I learned" --text-file story.md'],
      notes: ["Pictures in the old text are gone afterwards. A published story shows the change only after 'Save and publish' in the editor"],
      plan: (parsed) => {
        const { html, about } = written(parsed);
        return {
          target: `the text of ${id(parsed.positionals)}`, about, page: edit(id(parsed.positionals)), steps: ["Select everything in the editor and put the new title and text in its place", "Wait for 'Saved'"],
          recipe: [{ paste: html, into: EDITOR }, { ends: "Saving" }, SAVED], readBack: "medium-axi write list",
        };
      },
    }),
    publish: does({
      path: "write publish", summary: "Publish a draft for everybody", positionals: [STORY_ARG], flags: [TOPIC_FLAG, QUIET_FLAG], examples: ["medium-axi write publish 0a1b2c3d4e5f --topic writing --quiet"],
      plan: (parsed) => {
        const { mail, steps, recipe } = choices(parsed);
        const story = id(parsed.positionals);
        return {
          target: `the draft ${story}, for everybody${mail}`, page: `https://medium.com/p/${story}/submission?submitType=publishing-post&postPublishedType=initial`,
          steps: [...steps, "Press 'Publish' once. The story opens with 'Your story is published!'"],
          recipe: [...recipe, { press: "Publish", why: "Publishes the story" }, { address: "?postPublishedType" }],
          readBack: "medium-axi write list --tab published", help: [`Delete it: \`medium-axi write delete ${story}\``],
        };
      },
    }),
    delete: does({
      path: "write delete", summary: "Delete an own draft or story for good", positionals: [STORY_ARG], flags: [{ name: "published", type: "boolean", desc: "It is published: delete it on its page" }], examples: ["medium-axi write delete 0a1b2c3d4e5f", "medium-axi write delete 0a1b2c3d4e5f --published"],
      plan: (parsed) => {
        const story = id(parsed.positionals);
        const out = flagBool(parsed, "published");
        return {
          target: `the ${out ? "published story" : "draft"} ${story}`, page: out ? `https://medium.com/p/${story}` : "https://medium.com/me/stories", steps: [out ? "Press the three dots of the story ('More options')" : `Press the three dots beside the draft whose link holds ${story}`, `Press 'Delete ${out ? "story" : "draft"}', then 'Delete' in the question that follows`],
          recipe: [out ? { press: "More options", within: ":has(>[data-testid$=StoryOptionsButton])", why: "Opens the menu" } : { press: "Toggle actions menu", within: `tr:has(a[href*='${story}'])`, why: "Opens the menu" }, { press: /^Delete (story|draft|response)$/, why: "Asks to delete it" }, { press: "Delete", within: CONFIRM, why: "Deletes it for good" }, { ends: "Delete", within: CONFIRM }],
          readBack: `medium-axi write list${out ? " --tab published" : ""}`,
        };
      },
    }),
    import: does({
      path: "write import", summary: "Take a text from another site as a draft", positionals: [{ name: "link", desc: "The address of the text", required: true }], examples: ["medium-axi write import https://example.com/my-post"],
      plan: ({ positionals }) => {
        const link = positionals[0] as string;
        if (!/^https?:\/\/\S+$/.test(link)) usage(`'${link}' is no address`);
        return { target: `a new draft from ${link}`, page: "https://medium.com/p/import", steps: [`Put ${link} into the box`, "Press 'Import'; the draft then opens in the editor"], recipe: [{ paste: `<p>${link.replace(/&/g, "&amp;")}</p>`, into: ".js-importUrl" }, { press: "Import", why: "Makes the draft" }, { address: "/edit", loads: true }], readBack: "medium-axi write list" };
      },
    }),
    stats: shows({
      path: "write stats", summary: "Views, reads, followers of the month and of each story, or the audience", flags: [{ name: "audience", type: "boolean", desc: "The tab Audience: followers and e-mail subscribers" }], examples: ["medium-axi write stats", "medium-axi write stats --audience"],
      plan: (parsed) => ({ page: `https://medium.com/me/${flagBool(parsed, "audience") ? "audience" : "stats"}`, holds: "each number with its name in the line below" }),
    }),
    schedule: does({
      path: "write schedule", summary: "Publish a draft at a later time", positionals: [STORY_ARG], flags: [{ name: "at", type: "string", value: "<YYYY-MM-DD HH:MM>", desc: "When, in the time zone of the page", required: true }, TOPIC_FLAG, QUIET_FLAG], examples: ['medium-axi write schedule 0a1b2c3d4e5f --at "2030-01-07 09:00" --quiet'],
      plan: (parsed) => {
        const at = flagString(parsed, "at") as string;
        const [, year = "", month = "", day = "", hour = "", minute = ""] = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(at) ?? usage(`'${at}' is no time`, ["Write it as `2030-01-07 09:00`"]);
        const then = new Date(+year, +month - 1, +day, +hour, +minute);
        if (then.getMonth() !== +month - 1 || then.getDate() !== +day || then.getHours() !== +hour) usage(`'${at}' is not in the calendar`);
        if (then.getTime() <= Date.now()) usage(`'${at}' is over already`);
        const { mail, steps, recipe } = choices(parsed);
        const story = id(parsed.positionals);
        return {
          target: `the draft ${story}, for everybody, at ${at}${mail}`, about: { at }, page: `https://medium.com/p/${story}/submission?submitType=publishing-post&postPublishedType=initial`,
          steps: [...steps, "Press 'Schedule for later'", "Press the day and time below 'Schedule a time to publish': a calendar opens", `Go to ${month}/${year} with the arrow on its right, press ${Number(day)}, then ${hour} in the left column and ${minute} in the right one`, `See that the line says ${Number(month)}/${Number(day)}/${year} and the time, then press 'Schedule to publish'`],
          recipe: [...recipe, { press: "Schedule for later", why: "Opens the day and the time" }, { press: /^\d+\/\d+\/\d{4}/, why: "Opens the calendar" }], leaves: "choose month, day, hour and minute in the calendar, then press 'Schedule to publish'",
          readBack: "medium-axi write list --tab scheduled", help: ["Take it back: 'Review scheduled story' in the menu of the story in that list, then 'Cancel scheduling'", `Delete it: \`medium-axi write delete ${story}\``],
        };
      },
    }),
  },
} satisfies Group;
