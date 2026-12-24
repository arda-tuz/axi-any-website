import { randomUUID } from "node:crypto";
import { defineWrite, dict, dicts, fail, flagBool, flagList, flagString, formatBytes, fullHint, list as listOf, listView, plural, str, truncate, usage, view, type Command, type Dict, type Group, type State, type WritePlan } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { readRecord, readRecords, titleOf, transaction, type Change } from "../../records.ts";
import { wordsGiven } from "../../target.ts";
import { toolAnswer } from "../../tools.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { toMarkdown } from "../block/inline.ts";
import { needBlocks, pageOf, spotOf, treeOf } from "../block/tree.ts";
import { localFiles, uploadSteps } from "../file/upload.ts";
import { api } from "./api.ts";
import { threadsOf } from "./threads.ts";

const BIN = "notion-axi";
const TEXT = [
  { name: "text", type: "string" as const, value: "<markdown>", desc: "What to say; bold, links, code and mentions as Markdown" },
  { name: "file", type: "string" as const, value: "<path|->", desc: "The text in a file, or stdin" },
];
const COMMENTS = { name: "comment", desc: "Ids of comments, as `comment <page>` prints them", required: true, variadic: true } as const;
const THREADS = { name: "thread", desc: "Ids of threads, as `comment <page>` prints them", required: true, variadic: true } as const;
const idOf = (text: string, what: string): string => {
  const ref = parseRef(text);
  return ref ? (ref.discussion ?? ref.id) : usage(`'${text}' is not the id of a ${what}`, [`Run \`${BIN} comment <page>\` for the ids`]);
};

const list: Command = {
  spec: {
    path: "comment list",
    summary: "The open comment threads of a page or block: the words they stand on, who said what and when (`comment <page>` does the same)",
    positionals: [{ name: "page or block", desc: "Id, link or exact title of a page; id or link of a block", required: true }],
    flags: [
      { name: "resolved", type: "boolean", desc: "Only the resolved threads" },
      { name: "all", type: "boolean", desc: "Open and resolved ones" },
      { name: "full", type: "boolean", desc: "Whole texts" },
    ],
    examples: [`${BIN} comment <page>`, `${BIN} comment <page> --resolved`],
    screen: "list",
  },
  run: async (parsed) => {
    const id = await spotOf(parsed);
    const tree = await treeOf(id);
    const [all, resolved, full] = [flagBool(parsed, "all"), flagBool(parsed, "resolved"), flagBool(parsed, "full")];
    const threads = await threadsOf(tree);
    const said = threads.filter((one) => !one.suggestion);
    const shown = said.filter((one) => all || one.resolved === resolved);
    const page = pageOf(tree.root);
    const where = tree.root.type === "page" ? `'${titleOf(tree.root)}'` : `the block ${short(id)}`;
    const which = all ? "" : resolved ? "resolved " : "open ";
    const longest: number[] = [];
    const cut = (text: string, max: number): string => {
      const one = truncate(text, full ? Infinity : max);
      if (one.truncated) longest.push(one.total);
      return one.text;
    };
    const pending = threads.filter((one) => one.suggestion && !one.resolved).length;
    const rest = said.length - shown.length;
    return listView({
      name: "threads",
      noun: `${which}thread`,
      view: view(`${which}comments on ${where}`, "in the order of the page"),
      page: page === id ? link(id) : link(page, id),
      open: "nothing: every thread stands here whole",
      rows: shown.map((one) => ({
        id: short(one.id),
        on: cut(one.on, 200),
        ...(all ? { state: one.resolved ? "resolved" : "open" } : {}),
        comments: one.comments.map((comment) => ({ id: short(comment.id), who: comment.who, when: comment.when, text: cut(comment.text, 1000), ...(comment.answers ? { answers: comment.answers } : {}), ...(comment.record.resolved === true && !one.resolved ? { state: "resolved" } : {}), ...(comment.reactions ? { reactions: comment.reactions } : {}), ...(comment.files ? { files: comment.files } : {}) })),
      })),
      total: shown.length,
      offset: 0,
      emptyScope: `on ${where}`,
      help: [
        ...(longest.length ? [fullHint(`${BIN} comment ${short(id)} --full`, "text", Math.max(...longest))] : []),
        ...(shown.length ? [`Reply: \`${BIN} comment add ${short(page)} --reply <thread> "<words>"\`; done: \`${BIN} comment resolve <thread>\``] : []),
        ...(rest && !all ? [`${plural(rest, "more thread")} ${resolved ? "still open" : "resolved"}: \`${BIN} comment ${short(id)}${resolved ? "" : " --resolved"}\``] : []),
        ...(pending ? [`${plural(pending, "suggested edit")} besides: \`${BIN} suggest ${short(id)}\``] : []),
      ],
    });
  },
};

const add = defineWrite(api, {
  spec: {
    path: "comment add",
    summary: "Comment on a page, on a block, on some words of a page, or reply to a thread",
    positionals: [{ name: "page or block", desc: "What to comment on, by id, link or title; not needed with --reply" }, { name: "words", desc: "The comment, as Markdown (or --text, --file)" }],
    flags: [
      ...TEXT,
      { name: "on", type: "string", value: "<words>", desc: "Words of the page to stand on: all of them, or the start and end with ... between" },
      { name: "reply", type: "string", value: "<thread>", desc: "Answer in this thread" },
      { name: "attach", type: "repeat", value: "<path or address>", desc: "Attach a file; repeat for up to three" },
    ],
    examples: [`${BIN} comment add <page> "Looks **good**"`, `${BIN} comment add <page> --on "the last quarter" "Which one?"`, `${BIN} comment add --reply <thread> "Q3"`],
  },
  noDiff: "a new comment has no state before it: `notion-axi comment <page>` shows it",
  plan: async (parsed) => {
    // An answer needs no page, so its one word is what it says.
    const words = flagString(parsed, "reply") ? parsed.positionals.at(-1) : parsed.positionals[1];
    const markdown = await wordsGiven(parsed, "text", words);
    const attach = flagList(parsed, "attach");
    if (!markdown?.trim() && !attach.length) usage("there is nothing to say", [`${BIN} comment add <page> "<markdown>"`, "Or --file <path>"]);
    const [on, reply] = [flagString(parsed, "on"), flagString(parsed, "reply")];
    if (on && reply) usage("--on starts a thread, --reply answers in one: give one of them");
    if (!parsed.positionals[0] && !reply) usage("say what to comment on: <page or block>, or --reply <thread>");
    const thread = reply ? idOf(reply, "thread") : undefined;
    const id = parsed.positionals[0] && !thread ? await spotOf(parsed) : undefined;
    const local = await localFiles(attach);
    const { steps, ids } = await uploadSteps(local.files);
    await local.done();
    const files = local.files.map((file) => `${file.name} (${formatBytes(file.bytes)})`).join(", ");
    const check = id ? { check: `${BIN} comment ${short(id)}` } : {};
    const effect = `${thread ? "reply" : "comment"}: ${truncate(markdown ?? "", 200).text}${files ? ` with ${files}` : ""}`;
    if (on) {
      if (attach.length) usage("a comment on words of a page takes no file at first: attach it in a reply");
      const block = (await needBlocks([id as string]))[0] as Dict;
      return {
        target: `"${on}" on ${link(pageOf(block))}`,
        effect,
        operation: "mcp-comment-create",
        input: { body: { page_id: pageOf(block), selection_with_ellipsis: on, markdown } },
        after: (answer) => {
          const made = dict(toolAnswer(answer).result);
          return made.id ? { id: short(str(made.id)), thread: short(str(made.discussion_id)), on } : undefined;
        },
        whole: true,
        done: "commented",
        ...check,
      };
    }
    const body = (made: string[]): Dict => ({ ...(thread ? { discussion_id: thread } : { parent: { block_id: id } }), ...(markdown?.trim() ? { markdown } : { rich_text: [] }), ...(made.length ? { attachments: made.map((one) => ({ file_upload_id: one })) } : {}) });
    const plan: Omit<WritePlan, "operation" | "input" | "steps"> = {
      target: thread ? `the thread ${short(thread)}` : link(id as string),
      effect,
      after: (answer) => {
        const made = dict(answer);
        return { id: short(str(made.id)), thread: short(str(made.discussion_id)), text: dicts(made.rich_text).map((piece) => str(piece.plain_text)).join(""), ...(files ? { files } : {}) };
      },
      whole: true,
      done: thread ? "replied" : "commented",
      ...check,
    };
    if (!steps.length) return { ...plan, operation: "rest-comment-create", input: { body: body([]) } };
    return { ...plan, steps: [...steps, { says: "send the comment", operation: "rest-comment-create", input: { body: body(local.files.map(() => "(the id of the upload)")) }, from: (answers) => ({ body: body(ids(answers)) }) }] };
  },
});

const textOf = (one: Dict | undefined): State => ({ text: toMarkdown(one?.text) });

const edit = defineWrite(api, {
  spec: {
    path: "comment edit",
    summary: "Change the text of one of your comments",
    positionals: [{ ...COMMENTS, variadic: false, desc: "Its id, as `comment <page>` prints it" }],
    flags: TEXT,
    needs: ["text"],
    examples: [`${BIN} comment edit <comment> --text "Looks good, with **one** change"`],
  },
  plan: async (parsed) => {
    const id = idOf(parsed.positionals[0] as string, "comment");
    const markdown = (await wordsGiven(parsed)) ?? usage("a comment needs its new text", ['Give --text "<markdown>" or --file <path>']);
    return {
      target: `the comment ${short(id)}`,
      effect: `its text becomes: ${truncate(markdown, 200).text}`,
      operation: "rest-comment-update",
      input: { path: { id }, body: { markdown } },
      after: (answer) => ({ text: dicts(dict(answer).rich_text).map((piece) => str(piece.plain_text)).join("") }),
      whole: true,
      read: async () => textOf(await readRecord("comment", id)),
      done: "changed the comment",
    };
  },
});

const states = async (ids: string[]): Promise<State> => Object.fromEntries((await readRecords(ids.map((id) => ({ table: "comment" as const, id })))).map((one, i) => [short(ids[i] as string), one === undefined ? "no such comment" : one.alive === false ? "deleted" : "there"]));

const del = defineWrite(api, {
  spec: { path: "comment delete", summary: "Delete comments for good; a thread goes with its last one", positionals: [COMMENTS], examples: [`${BIN} comment delete <comment>`] },
  plan: async (parsed) => {
    const ids = parsed.positionals.map((one) => idOf(one, "comment"));
    return {
      target: ids.map((id) => `the comment ${short(id)}`).join(", "),
      effect: "delete for good",
      steps: ids.map((id) => ({ says: `delete ${short(id)}`, operation: "rest-comment-delete", input: { path: { id } } })),
      sets: Object.fromEntries(ids.map((id) => [short(id), "deleted"])),
      // The site answers a deletion with the comment it was: that it answers is the news.
      after: (answer) => (dict(answer).object === "comment" ? Object.fromEntries(ids.map((id) => [short(id), "deleted"])) : undefined),
      read: () => states(ids),
      done: `deleted ${plural(ids.length, "comment")}`,
    };
  },
});

/** Resolve or reopen threads. A page holds one discussion in which every comment can head a thread of its own; then the comment has the mark. */
const settle = (name: "resolve" | "reopen"): Command => {
  const resolved = name === "resolve";
  return defineWrite(api, {
    spec: { path: `comment ${name}`, summary: resolved ? "Mark threads as resolved" : "Open resolved threads again", positionals: [THREADS], examples: [`${BIN} comment ${name} <thread>`] },
    plan: async (parsed) => {
      const ids = parsed.positionals.map((one) => idOf(one, "thread"));
      const found = await readRecords(ids.flatMap((id) => [{ table: "discussion", id }, { table: "comment", id }]));
      const threads = ids.map((id, i) => {
        const [discussion, comment] = [found[2 * i], found[2 * i + 1]];
        return discussion ? { id, table: "discussion" as const, record: discussion } : comment ? { id, table: "comment" as const, record: comment } : fail("NOT_FOUND", `no thread has the id ${short(id)}`, [`Run \`${BIN} comment <page> --all\` for the ids`]);
      });
      const heads = resolved ? [] : (await readRecords(threads.filter((one) => one.table === "discussion").flatMap((one) => listOf(one.record.comments).map((id) => ({ table: "comment", id: str(id) }))))).filter((one) => one?.resolved === true) as Dict[];
      const above = resolved ? [] : threads.filter((one) => one.table === "comment").map((one) => str(one.record.parent_id));
      const state = (records: Array<Dict | undefined>): State => Object.fromEntries(records.map((one, i) => [short(ids[i] as string), one?.resolved === true ? "resolved" : "open"]));
      const changes: Change[] = [
        ...threads.map((one): Change => ({ table: one.table, id: one.id, command: "update", args: { resolved } })),
        ...heads.map((one): Change => ({ table: "comment", id: str(one.id), command: "update", args: { resolved } })),
        ...above.map((id): Change => ({ table: "discussion", id, command: "update", args: { resolved } })),
      ];
      const wanted = resolved ? "resolved" : "open";
      return {
        target: ids.map((id) => `the thread ${short(id)}`).join(", "),
        effect: resolved ? "mark as resolved" : "open again",
        operation: "transact",
        input: { body: await transaction(changes) },
        first: state(threads.map((one) => one.record)),
        sets: Object.fromEntries(ids.map((id) => [short(id), wanted])),
        read: async () => state(await readRecords(threads.map(({ table, id }) => ({ table, id })))),
        noop: (now) => (Object.values(now).every((one) => one === wanted) ? `already ${wanted}` : undefined),
        done: `${resolved ? "resolved" : "reopened"} ${plural(ids.length, "thread")}`,
      };
    },
  });
};

const react = defineWrite(api, {
  spec: {
    path: "comment react",
    summary: "Add your emoji reaction to a comment, or take it back",
    positionals: [
      { name: "comment", desc: "Its id, as `comment <page>` prints it", required: true },
      { name: "emoji", desc: "One emoji", required: true },
    ],
    flags: [{ name: "remove", type: "boolean", desc: "Take it back" }],
    examples: [`${BIN} comment react <comment> 👍`, `${BIN} comment react <comment> 👍 --remove`],
  },
  plan: async (parsed) => {
    const [given, icon] = parsed.positionals as [string, string];
    const id = idOf(given, "comment");
    const remove = flagBool(parsed, "remove");
    const [user, { id: spaceId }] = await Promise.all([currentUser(), currentWorkspace()]);
    const reactions = async (): Promise<Dict[]> => {
      const comment = (await readRecord("comment", id)) ?? fail("NOT_FOUND", `no comment has the id ${short(id)}`, [`Run \`${BIN} comment <page>\` for the ids`]);
      const ids = listOf(comment.reactions).map((one) => str(one));
      return ids.length ? (await readRecords(ids.map((one) => ({ table: "reaction", id: one })))).filter((one): one is Dict => one !== undefined) : [];
    };
    const mine = (one: Dict): boolean => dicts(one.actors).some((actor) => actor.id === user.id);
    const state = (all: Dict[]): State => ({ "your reactions": all.filter(mine).map((one) => str(one.icon)).join(" ") || "none", [icon]: `${dicts(all.find((one) => one.icon === icon)?.actors).length}` });
    const now = await reactions();
    const there = now.find((one) => one.icon === icon);
    const me = { table: "notion_user", id: user.id };
    const fresh = randomUUID();
    const changes: Change[] = remove
      ? [{ table: "reaction", id: str(there?.id, fresh), path: ["actors"], command: "keyedObjectListRemove", args: { remove: me } }]
      : there
        ? [{ table: "reaction", id: str(there.id), path: ["actors"], command: "keyedObjectListAfter", args: { value: me } }]
        : [
            { table: "reaction", id: fresh, command: "set", args: { id: fresh, version: 1, last_version: 1, parent_id: id, parent_table: "comment", space_id: spaceId, icon, actors: [me], created_time: Date.now() } },
            { table: "comment", id, path: ["reactions"], command: "listAfter", args: { id: fresh } },
          ];
    const has = there ? mine(there) : false;
    return {
      target: `the comment ${short(id)}`,
      effect: `${remove ? "take back" : "react with"} ${icon}`,
      operation: "transact",
      input: { body: await transaction(changes) },
      first: state(now),
      read: async () => state(await reactions()),
      noop: () => (has === !remove ? `your ${icon} is ${remove ? "not on it" : "on it already"}` : undefined),
      done: remove ? `took back ${icon}` : `reacted with ${icon}`,
    };
  },
});

const comment: Group = {
  name: "comment",
  summary: "Comments: read the threads of a page, comment on a page, a block or some words, reply, edit, resolve, react, delete",
  subcommands: { list, add, edit, delete: del, resolve: settle("resolve"), reopen: settle("reopen"), react },
  fallback: "list",
};

export default comment;
