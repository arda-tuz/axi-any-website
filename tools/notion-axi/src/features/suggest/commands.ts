import { randomUUID } from "node:crypto";
import { defineWrite, dict, dicts, fail, flagString, head, list as listOf, listView, moves, plural, str, usage, view, type Command, type Dict, type Group, type Output, type State } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { plain, readRecord, readRecords, titleOf, transaction, type Change } from "../../records.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { threadsOf } from "../comment/threads.ts";
import { toMarkdown, toRich } from "../block/inline.ts";
import { needBlocks, pageOf, setProperties, spotOf, treeOf } from "../block/tree.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const ONES = { name: "suggestion", desc: "Ids, as `suggest <page>` prints them", required: true, variadic: true } as const;

const marksOf = (piece: unknown): unknown[][] => listOf(listOf(piece)[1]).map(listOf);
const pieceOf = (text: unknown, marks: unknown[][]): unknown[] => (marks.length ? [text, marks] : [text]);

/** A text as it is when this suggestion is taken or turned down; what other suggestions say about it stays. */
export function decided(rich: unknown, id: string, take: boolean): unknown[] {
  return listOf(rich).flatMap((piece) => {
    const marks = marksOf(piece);
    const own = marks.filter((mark) => mark[1] === id && /^s(i|r|a|ua)$/.test(str(mark[0])));
    if (!own.length) return [piece];
    // `si` puts words in, `sr` takes them out, `sa` gives them a look and `sua` takes one away.
    if (own.some((mark) => mark[0] === (take ? "sr" : "si"))) return [];
    const looks = (kind: string): string[] => own.filter((mark) => mark[0] === kind).flatMap((mark) => listOf(mark[2]).map((one) => JSON.stringify(Array.isArray(one) ? one : [one])));
    const gone = take ? looks("sua") : [];
    const more = take ? looks("sa").map((one) => JSON.parse(one) as unknown[]) : [];
    return [pieceOf(listOf(piece)[0], [...marks.filter((mark) => !own.includes(mark) && !gone.includes(JSON.stringify(mark))), ...more])];
  });
}

const touches = (rich: unknown, id: string): boolean => listOf(rich).some((piece) => marksOf(piece).some((mark) => mark[1] === id && /^s/.test(str(mark[0]))));

/** What a suggestion changes in one block, as text before and after. */
function diffOf(block: Dict, id: string): { was: string; becomes: string } | undefined {
  const changed = Object.values(dict(block.properties)).filter((rich) => touches(rich, id));
  const whole = dicts(dict(block.format).suggestions).find((one) => one.discussionId === id);
  if (!changed.length && !whole) return undefined;
  const text = (take: boolean): string => (changed.length ? changed : [dict(block.properties).title]).map((rich) => toMarkdown(decided(rich, id, take))).join(" | ");
  if (whole?.type === "insert") return { was: "(no such block)", becomes: text(true) };
  if (whole?.type === "remove") return { was: text(false), becomes: "(the block goes)" };
  return { was: text(false), becomes: text(true) };
}

const list: Command = {
  spec: {
    path: "suggest list",
    summary: "The suggested edits of a page that wait for a decision: the text before and after (`suggest <page>` does the same)",
    positionals: [{ name: "page or block", desc: "Id, link or exact title of a page; id or link of a block", required: true }],
    notes: ["Notion takes a decided one off its page; `suggest show <id>` still says how it ended"],
    examples: [`${BIN} suggest <page>`],
    screen: "list",
  },
  run: async (parsed) => {
    const id = await spotOf(parsed);
    const tree = await treeOf(id);
    const blocks = [tree.root, ...tree.nodes.map((node) => node.block)];
    const rows = (await threadsOf(tree)).filter((one) => one.suggestion && !one.resolved).map((one) => {
      const first = one.comments[0];
      const diffs = blocks.map((block) => diffOf(block, one.id)).filter((diff) => diff !== undefined);
      return {
        id: short(one.id),
        who: first?.who ?? "",
        when: first?.when ?? "",
        was: diffs.map((diff) => diff.was).join("\n"),
        becomes: diffs.map((diff) => diff.becomes).join("\n"),
        comments: one.comments.filter((comment) => comment.text).map((comment) => `${comment.who}: ${comment.text}`).join("\n"),
      };
    });
    const where = tree.root.type === "page" ? `'${titleOf(tree.root)}'` : `the block ${short(id)}`;
    return listView({
      name: "suggestions",
      noun: "suggestion",
      view: view(`open suggested edits on ${where}`, "in the order of the page"),
      page: pageOf(tree.root) === id ? link(id) : link(pageOf(tree.root), id),
      open: `${BIN} suggest show <id>`,
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: `on ${where}`,
      help: rows.length ? [`Decide: \`${BIN} suggest accept <id>\` or \`${BIN} suggest reject <id>\``] : [],
    });
  },
};

const idOf = (text: string): string => {
  const ref = parseRef(text);
  return ref ? (ref.discussion ?? ref.id) : usage(`'${text}' is not the id of a suggestion`, [`Run \`${BIN} suggest <page>\` for the ids`]);
};

/** Suggestions with the blocks they change. */
async function suggestions(ids: string[]): Promise<Array<{ id: string; record: Dict; blocks: Dict[] }>> {
  const found = await readRecords(ids.map((id) => ({ table: "discussion" as const, id })));
  const records = found.map((one, i) => (one?.type === "suggestion" ? one : fail("NOT_FOUND", `no suggestion has the id ${short(ids[i] as string)}`, [`Run \`${BIN} suggest <page>\` for the ids`])));
  const inside = records.map((one) => [...new Set([str(one.parent_id), ...listOf(dict(one.context).modifiedBlockIds).map((id) => str(id))])]);
  const all = [...new Set(inside.flat())];
  const blocks = await readRecords(all.map((id) => ({ table: "block" as const, id })));
  return records.map((record, i) => ({ id: ids[i] as string, record, blocks: (inside[i] as string[]).map((id) => blocks[all.indexOf(id)]).filter((one): one is Dict => one !== undefined) }));
}

const outcomeOf = (record: Dict | undefined): string => (record?.resolved !== true ? "open" : dict(record.context).rejected === true ? "rejected" : "accepted");

const show: Command = {
  spec: { path: "suggest show", summary: "One suggested edit: the text before and after, what was said about it", positionals: [{ name: "suggestion", desc: "Its id, as `suggest <page>` prints it", required: true }], examples: [`${BIN} suggest show <suggestion>`], screen: "item" },
  run: async (parsed) => {
    const id = idOf(parsed.positionals[0] as string);
    const [one] = await suggestions([id]);
    const { record, blocks } = one as { record: Dict; blocks: Dict[] };
    const said = (await readRecords(listOf(record.comments).map((comment) => ({ table: "comment", id: str(comment) })))).map((comment) => toMarkdown(comment?.text)).filter(Boolean);
    const page = blocks[0] ? pageOf(blocks[0]) : str(record.nav_parent_id);
    const state = outcomeOf(record);
    return {
      ...head(view(`suggested edit ${short(id)}`), { page: link(page, str(record.parent_id)) }),
      state,
      changes: blocks.flatMap((block) => {
        const diff = diffOf(block, id);
        return diff ? [{ block: short(str(block.id)), ...diff }] : [];
      }),
      ...(said.length ? { comments: said } : {}),
      ...moves(state === "open" ? [{ action: "take it", command: `${BIN} suggest accept ${short(id)}` }, { action: "turn it down", command: `${BIN} suggest reject ${short(id)}` }, { action: "say something about it", command: `${BIN} comment add --reply ${short(id)} "<words>"` }] : [], state === "open" ? [] : [`decide it: it is ${state} already`]),
    } as Output;
  },
};

/** The pieces of a rich text between two positions of its characters. */
function slice(rich: unknown[], from: number, to: number): unknown[] {
  let at = 0;
  return rich.flatMap((piece) => {
    const text = str(listOf(piece)[0]);
    const [start, end] = [Math.max(from - at, 0), Math.min(to - at, text.length)];
    at += text.length;
    return start < end ? [pieceOf(text.slice(start, end), marksOf(piece))] : [];
  });
}

const add = defineWrite(api, {
  spec: {
    path: "suggest add",
    summary: "Suggest a change to some words of a page, for somebody to accept or reject",
    positionals: [{ name: "page or block", desc: "Where the words are", required: true }],
    flags: [
      { name: "old", type: "string", value: "<words>", required: true, desc: "Words that are there now, in one block, without Markdown marks" },
      { name: "new", type: "string", value: "<markdown>", desc: "What should stand there; without it the words should go" },
      { name: "insert", type: "string", value: "before|after", choices: ["before", "after"], desc: "Keep the old words and put the new ones beside them" },
      { name: "property", type: "string", value: "<name>", desc: "In this text property of a row (`title` for the title), not in the content" },
      { name: "comment", type: "string", value: "<markdown>", desc: "Why" },
    ],
    needs: ["new"],
    examples: [`${BIN} suggest add <page> --old "next week" --new "on **Friday**"`, `${BIN} suggest add <page> --old "Berlin" --insert after --new " (Germany)" --comment "Which one?"`],
  },
  plan: async (parsed) => {
    const [old, fresh, insert, property] = [flagString(parsed, "old") as string, flagString(parsed, "new") ?? "", flagString(parsed, "insert"), flagString(parsed, "property")];
    if (insert && !fresh) usage("--insert needs the words: --new <markdown>");
    const id = await spotOf(parsed);
    let places: Array<{ block: Dict; key: string }>;
    if (property) {
      const block = (await needBlocks([id]))[0] as Dict;
      const schema = block.parent_table === "collection" ? dict((await readRecord("collection", str(block.parent_id)))?.schema) : {};
      const key = /^title$/i.test(property) ? "title" : (Object.keys(schema).find((one) => str(dict(schema[one]).name).toLowerCase() === property.toLowerCase()) ?? usage(`no property is called '${property}'`, [`They are: ${Object.values(schema).map((one) => str(dict(one).name)).join(", ")}`]));
      places = [{ block, key }];
    } else {
      const tree = await treeOf(id);
      places = [...(tree.root.type === "page" ? [] : [tree.root]), ...tree.nodes.map((node) => node.block)].flatMap((block) => Object.keys(dict(block.properties)).filter((key) => block.type === "table_row" || /^(title|caption)$/.test(key)).map((key) => ({ block, key })));
    }
    const raw = (rich: unknown): string => listOf(rich).map((piece) => str(listOf(piece)[0])).join("");
    const hits = places.filter(({ block, key }) => raw(dict(block.properties)[key]).includes(old));
    if (!hits.length) fail("NOT_FOUND", `the words '${old}' are not there`, ["They have to stand in one block, letter for letter and without Markdown marks", `Run \`${BIN} block ${short(id)}\` for the texts`]);
    const { block, key } = hits[0] as { block: Dict; key: string };
    const rich = listOf(dict(block.properties)[key]);
    const text = raw(rich);
    if (hits.length > 1 || text.indexOf(old) !== text.lastIndexOf(old)) usage(`'${old}' stands there more than once: give more of the words, or the id of the block`, hits.slice(0, 10).map((hit) => `${short(str(hit.block.id))}  ${plain(dict(hit.block.properties)[hit.key]).slice(0, 100)}`));
    const [start, end] = [text.indexOf(old), text.indexOf(old) + old.length];
    const discussion = randomUUID() as string;
    const first = randomUUID();
    const [user, { id: spaceId }] = await Promise.all([currentUser(), currentWorkspace()]);
    const marked = (pieces: unknown[], mark: string): unknown[] => pieces.map((piece) => pieceOf(listOf(piece)[0], [...marksOf(piece), [mark, discussion]]));
    const middle = slice(rich, start, end);
    // New words look like those they replace, unless they bring marks of their own.
    const look = marksOf(middle[0]).filter((mark) => /^[bisch_]$/.test(str(mark[0])));
    const wanted = marked(toRich(fresh).map((piece) => (marksOf(piece).length ? piece : pieceOf(listOf(piece)[0], look))), "si");
    const next = [...slice(rich, 0, start), ...(insert === "before" ? [...wanted, ...middle] : insert === "after" ? [...middle, ...wanted] : [...marked(middle, "sr"), ...wanted]), ...slice(rich, end, text.length)];
    const now = Date.now();
    const why = flagString(parsed, "comment");
    const record = { version: 1, space_id: spaceId };
    const changes: Change[] = [
      { table: "discussion", id: discussion, command: "set", args: { id: discussion, ...record, type: "suggestion", parent_id: block.id, parent_table: "block", resolved: false, comments: [], ...(property ? { property_id: key } : {}), context: { rejected: false, modifiedBlockIds: [block.id], latestSessionId: randomUUID(), snapshot: { data: [] } } } },
      { table: "comment", id: first, command: "set", args: { id: first, ...record, parent_id: discussion, parent_table: "discussion", text: why ? toRich(why) : [[""]], alive: true, created_by_id: user.id, created_by_table: "notion_user", created_time: now, last_edited_time: now } },
      { table: "discussion", id: discussion, path: ["comments"], command: "listAfter", args: { id: first } },
      { table: "block", id: str(block.id), path: ["discussions"], command: "listAfter", args: { id: discussion } },
      ...setProperties(str(block.id), { [key]: next }),
    ];
    return {
      target: `the block ${link(pageOf(block), str(block.id))}`,
      effect: insert ? `suggest to put '${fresh}' ${insert} '${old}'` : fresh ? `suggest '${fresh}' instead of '${old}'` : `suggest to take out '${old}'`,
      operation: "transact",
      input: { body: await transaction(changes) },
      read: async (): Promise<State> => {
        const [one] = await suggestions([discussion]);
        const diff = (one?.blocks ?? []).map((each) => diffOf(each, discussion)).find(Boolean);
        return { suggestion: short(discussion), was: diff?.was ?? "", becomes: diff?.becomes ?? "" };
      },
      whole: true,
      done: "suggested the change",
      help: [`Decide: \`${BIN} suggest accept ${short(discussion)}\` or \`${BIN} suggest reject ${short(discussion)}\``],
    };
  },
});

const decide = (name: "accept" | "reject"): Command => {
  const take = name === "accept";
  const wanted = take ? "accepted" : "rejected";
  return defineWrite(api, {
    spec: { path: `suggest ${name}`, summary: take ? "Accept suggested edits: the text becomes as suggested" : "Reject suggested edits: the text stays as it was", positionals: [ONES], examples: [`${BIN} suggest ${name} <suggestion>`] },
    plan: async (parsed) => {
      const ids = parsed.positionals.map(idOf);
      const [found, user] = await Promise.all([suggestions(ids), currentUser()]);
      const blocks = new Map(found.flatMap((one) => one.blocks).map((block) => [str(block.id), block]));
      const changes: Change[] = [];
      for (const [id, block] of blocks) {
        const mine = found.filter((one) => one.record.resolved !== true && one.blocks.some((each) => each.id === id)).map((one) => one.id);
        const own = dicts(dict(block.format).suggestions).filter((one) => mine.includes(str(one.discussionId)));
        if (own.some((one) => /line_break/.test(str(one.type)))) usage(`${short(str(own[0]?.discussionId))} joins or splits paragraphs: decide it on the page`, [link(pageOf(block), id)]);
        const goes = own.some((one) => one.type === (take ? "remove" : "insert"));
        if (goes) changes.push({ table: "block", id, command: "update", args: { alive: false } }, { table: "block", id: str(block.parent_id), path: ["content"], command: "listRemove", args: { id } });
        for (const [key, rich] of Object.entries(dict(block.properties))) {
          const next = mine.reduce((text: unknown, one) => decided(text, one, take), rich);
          if (mine.some((one) => touches(rich, one))) changes.push(...setProperties(id, { [key]: next }));
        }
        changes.push(...own.map((one): Change => ({ table: "block", id, path: ["format", "suggestions"], command: "keyedObjectListRemove", args: { remove: { id: one.id } } })));
      }
      for (const { id, record } of found) if (record.resolved !== true) changes.push({ table: "discussion", id, command: "update", args: { resolved: true, context: { ...dict(record.context), rejected: !take, resolvedBy: { id: user.id, table: "notion_user" } } } });
      // Only what the suggestions are about: a to-do has its tick beside its text.
      const keys = new Map([...blocks].map(([id, block]) => [id, Object.keys(dict(block.properties)).filter((key) => found.some((one) => touches(dict(block.properties)[key], one.id)))]));
      const textIn = (block: Dict): string => (keys.get(str(block.id))?.length ? (keys.get(str(block.id)) as string[]) : ["title"]).map((key) => toMarkdown(dict(block.properties)[key])).join(" | ");
      const state = (all: Array<{ id: string; record: Dict; blocks: Dict[] }>): State => Object.fromEntries(all.flatMap((one) => [[short(one.id), outcomeOf(one.record)], ...one.blocks.map((block) => [`text ${short(str(block.id))}`, block.alive === false ? "(gone)" : textIn(block)])]));
      const open = found.filter((one) => one.record.resolved !== true);
      return {
        target: found.map((one) => `the suggestion ${short(one.id)} on ${link(one.blocks[0] ? pageOf(one.blocks[0]) : str(one.record.nav_parent_id))}`).join(", "),
        effect: take ? "make the text as suggested" : "leave the text as it was",
        operation: "transact",
        input: { body: await transaction(changes, { touch: [...new Set([...blocks.values()].map(pageOf))] }) },
        first: state(found),
        sets: Object.fromEntries(open.map((one) => [short(one.id), wanted])),
        read: async () => state(await suggestions(ids)),
        noop: () => (open.length ? undefined : `decided already: ${found.map((one) => `${short(one.id)} ${outcomeOf(one.record)}`).join(", ")}`),
        done: `${wanted} ${plural(open.length, "suggestion")}`,
      };
    },
  });
};

const suggest: Group = {
  name: "suggest",
  summary: "Suggested edits: propose a change of some words, see what waits for a decision, accept or reject it",
  subcommands: { list, show, add, accept: decide("accept"), reject: decide("reject") },
  fallback: "list",
};

export default suggest;
