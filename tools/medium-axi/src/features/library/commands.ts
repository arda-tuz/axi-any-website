import { flagBool, flagString, usage, type Group, type PositionalSpec } from "axi-site-kit";
import { does, LIST, LOCKED, pair, shows, STORIES } from "../../by-page.ts";
import { listRef, storyRef } from "../../refs.ts";

const ME = "https://medium.com/me";
const LIST_ARG: PositionalSpec = { name: "list", desc: "The link of the list, as `library lists` prints it (`medium.com/@name/list/...`), or `reading-list`", required: true };
const EXAMPLE = "https://medium.com/@me/list/agents-0a1b2c3d4e5f";
const HOLDS = "<id> | where and by whom | date | Gift story or Member only, when it is | title | subtitle | claps and responses beside their icons; `0 rows` when it is empty";
const MENU = { press: "More options", within: ":has(>[data-testid=readingListOptionsButton])", why: "Opens the menu of the list" } as const;
const DIALOG = "[role=dialog][aria-modal=true]";

const [keep, drop] = pair({
  on: { path: "library save-list", summary: "Save a list of somebody else to the library", positionals: [LIST_ARG], examples: ["medium-axi library save-list https://medium.com/@Medium/list/agents-0a1b2c3d4e5f"] },
  off: { path: "library unsave-list", summary: "Take a list of somebody else out of the library", positionals: [LIST_ARG], examples: ["medium-axi library unsave-list https://medium.com/@Medium/list/agents-0a1b2c3d4e5f"] },
  names: ["Save list", "Remove from Your library"],
  plan: ({ positionals }) => ({ target: `the list ${listRef(positionals[0] as string)}`, page: listRef(positionals[0] as string), readBack: "medium-axi library saved" }),
});

export default {
  name: "library",
  summary: "The owner's library: lists, saved lists, highlights, reading history, own responses",
  kind: "read",
  fallback: "lists",
  subcommands: {
    lists: shows({ path: "library lists", summary: "The owner's own lists", examples: ["medium-axi library lists"], limit: 20, plan: () => ({ page: `${ME}/lists`, holds: "<address of the list> | whose | name | number of stories | Private, when it is", rows: { rows: "a", around: true, id: LIST, marks: LOCKED }, help: ["Open one: `medium-axi library list https://medium.com/<address of the list>`"] }) }),
    list: shows({ path: "library list", summary: "The stories of one list, the owner's or anybody's", positionals: [LIST_ARG], examples: [`medium-axi library list ${EXAMPLE}`, "medium-axi library list reading-list"], limit: 30, plan: ({ positionals }) => ({ page: listRef(positionals[0] as string), holds: HOLDS, rows: STORIES }) }),
    saved: shows({ path: "library saved", summary: "Lists of others that the owner saved", examples: ["medium-axi library saved"], limit: 20, plan: () => ({ page: `${ME}/lists/saved`, holds: "<address of the list> | whose | name | number of stories; `0 rows` when none is saved", rows: { rows: "a", around: true, id: LIST } }) }),
    highlights: shows({ path: "library highlights", summary: "What the owner highlighted", examples: ["medium-axi library highlights"], plan: () => ({ page: `${ME}/list/highlights`, holds: "each highlight with its story; only the names of the tabs when there is none" }) }),
    history: shows({ path: "library history", summary: "The stories the owner opened, the last one first", examples: ["medium-axi library history --limit 20"], limit: 20, plan: () => ({ page: `${ME}/lists/reading-history`, holds: HOLDS, rows: STORIES }) }),
    responses: shows({ path: "library responses", summary: "The owner's own responses", examples: ["medium-axi library responses"], plan: () => ({ page: `${ME}/stories/responses`, holds: "each response with its story; only the names of the tabs when there is none" }) }),
    "save-list": keep,
    "unsave-list": drop,
    "new-list": does({
      path: "library new-list", summary: "Make a list", flags: [{ name: "name", type: "string", value: "<text>", desc: "At most 60 characters", required: true }, { name: "about", type: "string", value: "<text>", desc: "What it is for" }, { name: "private", type: "boolean", desc: "Only the owner sees it" }], examples: ['medium-axi library new-list --name "Agents" --private'],
      plan: (parsed) => {
        const [name, about] = [flagString(parsed, "name") as string, flagString(parsed, "about")];
        if (name.length > 60) usage(`the name has ${name.length} characters, Medium takes 60`);
        return {
          target: `a new ${flagBool(parsed, "private") ? "private" : "public"} list '${name}'`, page: `${ME}/lists`,
          steps: ["Press 'New list'", `Write '${name}' into 'Give it a name'`, ...(about ? [`Press 'Add a description' and write '${about}'`] : []), ...(flagBool(parsed, "private") ? ["Tick 'Make it private'"] : []), "Press 'Create'"],
          recipe: [{ press: "New list", why: "Opens the window" }, { fill: "Give it a name", text: name, within: DIALOG }, ...(about ? [{ press: "Add a description", within: DIALOG, why: "Opens the box for it" }, { fill: /description/i, text: about, within: DIALOG }] : []), ...(flagBool(parsed, "private") ? [{ tick: /private/, on: true, within: DIALOG }] : []), { press: "Create", within: DIALOG, why: "Makes the list" }, { address: "/list/", loads: true }],
          readBack: "medium-axi library lists",
        };
      },
    }),
    "edit-list": does({
      path: "library edit-list", summary: "Rename a list, describe it, make it private or public", positionals: [LIST_ARG], flags: [{ name: "name", type: "string", value: "<text>", desc: "The new name" }, { name: "about", type: "string", value: "<text>", desc: "The new description" }, { name: "private", type: "boolean", desc: "Only the owner sees it" }, { name: "public", type: "boolean", desc: "Everybody sees it" }], notes: ["At least one of the flags says what changes"], examples: [`medium-axi library edit-list ${EXAMPLE} --name "AI agents"`, `medium-axi library edit-list ${EXAMPLE} --public`],
      plan: (parsed) => {
        const [name, about, hide, show] = [flagString(parsed, "name"), flagString(parsed, "about"), flagBool(parsed, "private"), flagBool(parsed, "public")];
        if (hide && show) usage("a list is private or public, not both");
        if (!name && about === undefined && !hide && !show) usage("nothing to change: give --name, --about, --private or --public");
        return {
          target: `the list ${listRef(parsed.positionals[0] as string)}`, about: { ...(name ? { name } : {}), ...(about !== undefined ? { description: about } : {}), ...(hide || show ? { seen_by: hide ? "the owner only" : "everybody" } : {}) }, page: listRef(parsed.positionals[0] as string),
          steps: ["Press the three dots of the list, then 'Edit list info'", "Change what the printed values say", "Press 'Done'"],
          recipe: [MENU, { press: "Edit list info", why: "Opens the window" }, ...(name ? [{ fill: "Give it a name", text: name, within: DIALOG }] : []), ...(about !== undefined ? [{ press: /^(Add a )?description$/i, within: DIALOG, why: "Opens the box for it; a list that has a description shows the box at once" }, { fill: /description/i, text: about, within: DIALOG }] : []), ...(hide || show ? [{ tick: /private/, on: hide, within: DIALOG }] : []), { press: "Done", within: DIALOG, why: "Keeps the changes" }, { ends: "Edit list", within: DIALOG }],
          readBack: `medium-axi library list ${parsed.positionals[0]}`,
        };
      },
    }),
    "delete-list": does({
      path: "library delete-list", summary: "Delete a list for good; the stories stay", positionals: [LIST_ARG], examples: [`medium-axi library delete-list ${EXAMPLE}`],
      plan: ({ positionals }) => ({
        target: `the list ${listRef(positionals[0] as string)}`, page: listRef(positionals[0] as string), steps: ["Press the three dots of the list, then 'Delete list'", "Press 'Delete' in the question that follows"],
        recipe: [MENU, { press: "Delete list", why: "Asks to delete it" }, { press: /^Delete/, within: DIALOG, why: "Deletes the list for good" }, { ends: "Delete", within: DIALOG }], readBack: "medium-axi library lists",
      }),
    }),
    forget: does({
      path: "library forget", summary: "Take one story out of the reading history", positionals: [{ name: "story", desc: "Its link or `<owner>/<id>`", required: true }], examples: ["medium-axi library forget @Medium/0a1b2c3d4e5f"],
      plan: ({ positionals }) => {
        const { id } = storyRef(positionals[0] as string);
        return {
          target: `the story ${id} in the reading history`, page: `${ME}/lists/reading-history`, steps: [`Find the story whose link ends with ${id}`, "Press 'Remove from reading history' beside it"],
          recipe: [{ press: "Remove from reading history", within: `article:has(a[href*='${id}'])`, why: "Takes the story out of the history" }], readBack: "medium-axi library history",
        };
      },
    }),
    "clear-history": does({ path: "library clear-history", summary: "Empty the reading history for good", examples: ["medium-axi library clear-history"], plan: () => ({ target: "the whole reading history", page: `${ME}/lists/reading-history`, steps: ["Press 'Clear history'", "Confirm"], recipe: [{ press: "Clear history", why: "Asks to empty the history" }, { press: /^Clear/, within: DIALOG, why: "Empties the history for good" }, { ends: "Clear", within: DIALOG }], readBack: "medium-axi library history" }) }),
  },
} satisfies Group;
