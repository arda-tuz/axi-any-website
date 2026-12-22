import { defineWrite, dict, dicts, fail, flagBool, listView, num, preview, str, view, type Command, type Dict, type State } from "axi-site-kit";
import { dates, startOf } from "../../feed-item.ts";
import { classTabs, classUrl, opensPost } from "../../around.ts";
import { api as siteApi } from "../../api.ts";
import { inClass, readClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, postRef, when } from "../../piazza.ts";
import { labelOf } from "../../post.ts";
import { api } from "./api.ts";
import { byInstructor, findItem, ordered } from "./shared.ts";

/**
 * reading-list: the class's reading list (posts an instructor put on it) and confirming one as read.
 *
 * - The feed's Reading List filter sends `network.filter_feed {nid, sort, "must-reads": 1}` (qa
 *   bundle; read live). Each item carries `mr` (the version of its reading-list entry), `mrp` (required:
 *   "Added to reading list (required)"), `mrx` (when the entry expires, epoch ms) and `mru` (the
 *   version this account confirmed).
 * - A student's feed puts every entry that is not confirmed (`mru` != `mr`) and not past `mrx` under
 *   "my reading list"; the open post then offers "I've read this" (`content.confirm_read {cid, ver}`),
 *   and after that "Add back to reading list bin" (`content.confirm_read {cid}`, no version).
 * - Instructors see the same posts marked "Added to reading list", with no reading list bin and no
 *   "I've read this" (the page draws that button for students only).
 */

const POST_ARG = { name: "post", desc: "The post: its number (@24, 24), its id, or its address", required: true };

interface Entry {
  item: Dict;
  /** The page's mark on the feed item. */
  mark: string;
  expired: boolean;
  confirmed: boolean;
}

function entryOf(item: Dict, now: number): Entry {
  const mrx = num(item.mrx);
  const expired = mrx > 0 && now >= mrx;
  return {
    item,
    mark: expired ? "Added to reading list (expired)" : item.mrp ? "Added to reading list (required)" : "Added to reading list",
    expired,
    confirmed: num(item.mr) > 0 && num(item.mru) === num(item.mr),
  };
}

/** A student's "my reading list": an entry that is not confirmed and was not updated after it expired (qa bundle). */
const onMyList = (entry: Entry): boolean => {
  if (entry.confirmed || num(entry.item.mr) <= 0) return false;
  const mrx = num(entry.item.mrx);
  return !mrx || new Date(str(entry.item.updated)).getTime() < mrx;
};

async function readingList(nid: string, sort = "date_desc"): Promise<Dict[]> {
  const answer = dict(await siteApi.call("posts-filter", { body: { nid, sort, "must-reads": 1 } }));
  return dicts(answer.feed);
}

function entryState(entry: Entry | undefined): State {
  if (!entry) return { reading_list: "not on the reading list" };
  return { reading_list: entry.expired ? "expired" : entry.confirmed ? "confirmed: I've read this" : "on the reading list, not confirmed" };
}

// ---------------------------------------------------------------------------------------------

export const readingListCmd: Command = {
  spec: {
    path: "class-extra reading-list",
    screen: "list",
    summary: "The class's reading list (the feed's Reading List filter): the posts instructors added, required or expiring, and for a student whether each is confirmed (\"I've read this\")",
    flags: [CLASS_FLAG],
    examples: [`${BIN} class-extra reading-list`, `${BIN} class-extra reading-list --class <id>`],
    notes: [
      "Two requests: the class page (kept 10 minutes: the role and the saved sort, which the filter sends), then the Reading List filter. Reading it marks nothing read",
      "Instructors see the same posts, marked \"Added to reading list\"; the confirmation and the reading list bin are the students' (the page shows them to students only)",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const info = await readClassPage(nid);
    const now = Date.now();
    const entries = ordered(await readingList(nid, info.sort), info.sort).map((item) => entryOf(item, now));
    const toRead = entries.filter(onMyList).length;
    const c = inClass(parsed);
    return listView({
      name: "posts",
      noun: "post",
      view: view(`Reading List of class ${nid}`, "in the feed's order"),
      page: classUrl(nid),
      tabs: classTabs(parsed, "", info.instructor),
      open: opensPost(parsed),
      rows: entries.map((entry) => ({
        id: `@${num(entry.item.nr)}`,
        type: str(entry.item.type),
        subject: preview(htmlText(str(entry.item.subject)), 120),
        reading_list: entry.mark,
        ...(info.instructor ? {} : { mine: entry.expired ? "expired" : entry.confirmed ? "confirmed: I've read this" : "to read" }),
        ...(entry.item.mrx ? { expires: when(num(entry.item.mrx)) } : {}),
        by: byInstructor(entry.item) ? "Instr" : "-",
        ...dates(entry.item),
        snippet: startOf(entry.item),
      })),
      total: entries.length,
      offset: 0,
      emptyScope: `on the reading list of class ${nid}`,
      extra: !entries.length
        ? {}
        : info.instructor
          ? { role: "instructor: the page marks these posts \"Added to reading list\"; confirming (\"I've read this\") and the reading list bin are the students'" }
          : { my_reading_list: toRead ? `you have ${toRead} unread item${toRead === 1 ? "" : "s"} in your reading list` : "every post of the reading list is confirmed" },
      help: !entries.length
        ? []
        : [
            info.instructor
              ? `Run \`${BIN} class-extra reading-confirm <id>${c}\` to confirm one as a student does (the page offers it to students)`
              : `Run \`${BIN} class-extra reading-confirm <id>${c}\` once read ("I've read this"), \`class-extra reading-unconfirm <id>\` to put it back`,
          ],
    });
  },
};

// ---------------------------------------------------------------------------------------------

function confirmWrite(confirm: boolean) {
  const name = confirm ? "reading-confirm" : "reading-unconfirm";
  return defineWrite(api, {
    spec: {
      path: `class-extra ${name}`,
      summary: confirm
        ? "Confirm a reading-list post as read (the open post's \"I've read this\"): it leaves the student's reading list bin"
        : "Put a confirmed reading-list post back on the reading list (\"Add back to reading list bin\")",
      positionals: [POST_ARG],
      flags: [CLASS_FLAG],
      examples: [`${BIN} class-extra ${name} 24`, `${BIN} class-extra ${name} @24 --class <id> --dry-run`],
      notes: [
        "Requests: the Reading List filter, then the write, then the filter again to show the state the site keeps",
        "The page offers both buttons to students, on a post of the reading list whose entry has not expired",
      ],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const ref = postRef(String(parsed.positionals[0]));
      if (flagBool(parsed, "dry-run")) {
        return {
          target: `${labelOf(ref)} in class ${nid}`,
          effect: confirm ? `confirm ${labelOf(ref)} as read (I've read this)` : `put ${labelOf(ref)} back on the reading list`,
          operation: "class-extra-confirm-read",
          input: { body: confirm ? { cid: /^\d+$/.test(ref) ? `<id of @${ref}, read when sent>` : ref, ver: "<the version of its reading-list entry, read when sent>" } : { cid: /^\d+$/.test(ref) ? `<id of @${ref}, read when sent>` : ref } },
          done: "",
        };
      }
      const items = await readingList(nid);
      const now = Date.now();
      const item = findItem(items, ref);
      if (!item) fail("NOT_FOUND", `${labelOf(ref)} is not on the reading list of class ${nid}`, [`Run \`${BIN} class-extra reading-list --class ${nid}\``]);
      const entry = entryOf(item, now);
      if (entry.expired) fail("FORBIDDEN", `the reading-list entry of @${num(item.nr)} expired on ${when(num(item.mrx))}: the page no longer offers "I've read this" for it`, [`Run \`${BIN} class-extra reading-list --class ${nid}\``]);
      const nr = num(item.nr);
      const before = entryState(entry);
      let first = true;
      return {
        target: `@${nr} "${htmlText(str(item.subject))}" on the reading list of class ${nid}`,
        effect: confirm ? `confirm @${nr} as read (I've read this)` : `put @${nr} back on the reading list (Add back to reading list bin)`,
        operation: "class-extra-confirm-read",
        input: { body: confirm ? { cid: str(item.id), ver: num(item.mr) } : { cid: str(item.id) } },
        read: async () => {
          if (first) {
            first = false;
            return before;
          }
          const again = findItem(await readingList(nid), str(item.id));
          return entryState(again ? entryOf(again, Date.now()) : undefined);
        },
        noop: (state) => (confirm ? (state.reading_list?.startsWith("confirmed") ? `@${nr} is already confirmed as read` : undefined) : state.reading_list?.startsWith("on the reading list") ? `@${nr} is already on the reading list, not confirmed` : undefined),
        sets: { reading_list: confirm ? "confirmed: I've read this" : "on the reading list, not confirmed" },
        done: confirm ? `confirmed @${nr} as read` : `put @${nr} back on the reading list`,
        check: `${BIN} class-extra reading-list --class ${nid}`,
        help: [`Run \`${BIN} class-extra reading-list --class ${nid}\` for the whole reading list`],
      };
    },
  });
}

export const readingConfirm = confirmWrite(true);
export const readingUnconfirm = confirmWrite(false);
