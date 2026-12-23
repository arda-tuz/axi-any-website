import {
  defineWrite,
  dict,
  fail,
  flagBool,
  flagList,
  flagString,
  formatBytes,
  listView,
  num,
  str,
  strings,
  usage,
  view,
  type Command,
  type Dict,
  type FlagSpec,
  type Group,
  type Output,
  type Parsed,
  type State,
} from "axi-site-kit";
import { classUrl } from "../../around.ts";
import { storedSummary } from "../../compose.ts";
import { classFolders, foldersAsked, folderWords } from "../../folders.ts";
import { api as siteApi } from "../../api.ts";
import { audienceOf, classGroup, isAllGroups, ownGroup, recipients, TO_FLAG, toPhrase, toWords, type Audience, audienceAsked } from "../../audience.ts";
import { readClassPage, type ClassGroup, type ClassPage } from "../../class-page.ts";
import { draftAudience, draftForm, draftSummary, draftType, savedDrafts } from "../../drafts.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, postRef, postUrl, when } from "../../piazza.ts";
import { answerOf, audienceWords, classArg, current, firstThen, getPost, groupIdOf, idWhenSent, isDryRun, keptAudience, keptReadingList, labelOf, postName, versions, WHEN_SENT } from "../../post.ts";
import { site } from "../../site.ts";
import { appendLinks, bodyText, clientTime, detailsOf, editorFlag, editorOf, linkOf, localFile, preview, readBack, stored, TEXT_FLAG, uploads } from "../../text.ts";
import { api } from "./api.ts";

/**
 * Writing posts: New Post (to the class or privately), Edit, Delete, the New Post form's saved
 * drafts, the editor's own draft of an edit in progress, uploads and the account's uploaded files,
 * the edit history switch, Convert to Note and Mark as Duplicate.
 *
 * What the site was seen doing (docs/api-notes.md, docs/api-notes.md):
 * - `content.update` sends the whole post with `revision` = the number of versions it has now; a
 *   stale revision is answered `{bad: <the current post>}` and changes nothing. A public post is sent
 *   with `visibility: "all"`, a private one keeps `config.feed_groups` and is sent without
 *   `visibility` (with "all" the site makes it public).
 * - Every post write takes the post id; `content.get` also takes the number. A command given a number
 *   opens the post first (`content.get`), which marks it read, as opening it on the page does; saving an
 *   edit marks it read on the site anyway.
 * - `content.delete`, `network.delete_draft` and `user.remove_file` answer "OK" also for what does not
 *   exist, so those commands look first and say NOT_FOUND.
 * - The page also sends `content.edit` when an editor opens and `content.cancel_edit` on "Delete edit";
 *   saving and the editor drafts work without them (probed live) and nothing the page shows depends on
 *   them, so the tool does not send them.
 */

const POST_ARG = { name: "post", desc: "The post: its number (@59, 59), its id, or its address", required: true };
const SUMMARY_FLAG: FlagSpec = { name: "summary", type: "string", value: "<text>", desc: "The summary (the post's title line)" };
const BODY_FLAG: FlagSpec = { name: "body", type: "string", value: "<text>", desc: "The details: Markdown with --editor md (the default), HTML with --editor rte" };
const BODY_FILE_FLAG: FlagSpec = { name: "body-file", type: "string", value: "<path>", desc: "Read the details from this file instead of --body" };
const FOLDERS_FLAG: FlagSpec = { name: "folders", type: "list", value: "<a,b>", desc: "The folders to file it under, comma-separated, as `feed folders` lists them" };
const ATTACH_FLAG: FlagSpec = { name: "attach", type: "repeat", value: "<path>", desc: "Upload this file and link it at the end of the details (an image is shown inline); repeat for more" };
const EDITOR_FLAG: FlagSpec = editorFlag("Default: md for a new post, the post's own editor when it is edited");
const TYPE_FLAG: FlagSpec = { name: "type", type: "string", value: "<question|note>", choices: ["question", "note"], desc: "Post Type (default: question)" };
const ANON_FLAG: FlagSpec = { name: "anonymous", type: "string", value: "<no|stud|full>", choices: ["no", "stud", "full"], desc: "Show my name as: no (own name, the default), stud (anonymous to classmates), full (anonymous to everyone); the page offers it to students only" };

const refOf = (parsed: Parsed, at = 0): string => postRef(parsed.positionals[at] as string);
// ---------------------------------------------------------------------------------------------
// One post, opened

const TYPE_WORD: Record<string, string> = { question: "question", note: "note", poll: "poll" };

/** The post as the page opens it, without the read guard: the page's own Edit, Delete and Convert open it (and mark it read) too, and saving marks it read anyway. */
const openPost = getPost;

// ---------------------------------------------------------------------------------------------
// Post state as the write commands print it

/** The class's groups for a group post's name (the class page, kept 10 minutes); nothing is asked for another post. */
const groupsFor = async (post: Dict, nid: string): Promise<ClassGroup[]> => (groupIdOf(post) ? (await readClassPage(nid)).groups : []);

function postState(post: Dict, nid: string, groups: ClassGroup[] = []): State {
  const top = current(post);
  return {
    post: `@${num(post.nr)}`,
    type: TYPE_WORD[str(post.type)] ?? str(post.type),
    post_to: audienceWords(post, nid, groups),
    summary: htmlText(top.subject),
    details: detailsOf(top.content),
    folders: folderWords(post.folders) || "(none)",
    version: `${versions(post)}`,
  };
}

/** An update answer: the post, or the site's refusal of a stale revision (`{bad: <the post as it is>}`). */
function updated(answer: unknown, label: string, nid: string): Dict {
  const out = dict(answer);
  if (out.bad !== undefined) {
    const now = dict(out.bad);
    fail(site.errorCode, `${label} changed while it was being edited (it has ${versions(now)} versions now): the site kept it as it is`, [`Run \`${BIN} post-read view ${num(now.nr) || label} ${classArg(nid)}\`, then the same command again`], { retry: "yes: run the command again, it reads the post anew" });
  }
  if (!str(out.id)) fail(site.changedCode, `Piazza answered the edit of ${label} without the post`, [`Run \`${BIN} post-read view ${label} ${classArg(nid)}\``]);
  return out;
}

/**
 * A help line of a write is written before the site answers; this puts the new post's number and the
 * new draft's id (from `changed`) in place of `<number>` and `<id>`.
 */
function withAnswerIds(command: Command): Command {
  return {
    spec: command.spec,
    run: async (parsed) => {
      const out = await command.run(parsed);
      const rows = Array.isArray(out.changed) ? (out.changed as Dict[]) : [];
      const after = (what: string) => str(rows.find((row) => row.what === what)?.after);
      const nr = after("post").replace(/^@/, "");
      const id = after("draft");
      if (Array.isArray(out.help)) out.help = (out.help as string[]).map((line) => line.replace(/<number>/g, nr || "<number>").replace(/<id>/g, id || "<id>"));
      return out;
    },
  };
}

/** `noop` of a write that cannot be a no-op (the plan fails for a missing item): it makes the kit print `before` from the state the plan read. */
const showsBefore = (): undefined => undefined;

const dryPlan = (nid: string, ref: string, effect: string, operation: "post-write-update" | "post-write-autosave" | "post-write-history", body: Dict) => ({
  target: `${labelOf(ref)} in class ${nid}`,
  effect,
  operation,
  input: { body },
  done: "",
});

const READS_POST = "A post number is opened first (content.get) to find the post's id; opening a post marks it read, as on the page";

// ---------------------------------------------------------------------------------------------
// post-create, post-create-private, a post to a class group

const noFolder = (nid: string): never => usage("a new post needs at least one folder (--folders), as the page's New Post form does", [`Run \`${BIN} feed folders ${classArg(nid)}\` for the folders of the class`]);

const create = defineWrite(api, {
  spec: {
    path: "post-write create",
    needs: ["summary", "folders"],
    summary: "Post a new question or note (New Post): to the entire class, to a class group, or privately to instructors and chosen users",
    flags: [CLASS_FLAG, TYPE_FLAG, { ...SUMMARY_FLAG, desc: "The summary (required)" }, BODY_FLAG, BODY_FILE_FLAG, TEXT_FLAG, { ...FOLDERS_FLAG, desc: "The folders to file it under (at least one, as the page requires), comma-separated, as `feed folders` lists them" }, EDITOR_FLAG, TO_FLAG, ANON_FLAG, ATTACH_FLAG, { name: "draft", type: "string", value: "<id>", desc: "Post a saved draft: its id, as `feed drafts` lists it. The draft gives what the flags leave out (one request more); the site deletes it once it is posted" }],
    notes: [
      "Two requests: the class page (its folders, the account's groups, and the account's id, which the page always adds to a private post's recipients), the post; each --attach file is one upload more. --dry-run reads the class page too",
      "`--to group:all` is the page's \"All my groups\" (for an account in more than one): one post per group of the class, the account's or not",
      "The new post is in the class's feed at once and reaches its members as the page's New Post does",
    ],
    examples: [
      `${BIN} post-write create --class <id> --summary "deneme soru" --body "deneme metni" --folders other`,
      `${BIN} post-write create --type note --to instructors --summary "deneme özel not" --body "deneme" --folders other`,
      `${BIN} post-write create --type note --to group:project-1 --summary "deneme grup notu" --body "deneme" --folders other`,
      `${BIN} post-write create --summary "deneme" --body "ekte" --folders hw1 --attach ./deneme.txt --dry-run`,
    ],
  },
  noDiff: `a new post has no state before it: \`${BIN} post-read view <number>\` shows it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const draftId = flagString(parsed, "draft");
    // A saved draft fills what the flags leave out, as the page's New Post form opens with it.
    let saved: Dict | undefined;
    if (draftId) {
      const drafts = isDryRun(parsed) ? [] : await savedDrafts(nid);
      saved = drafts.find((one) => one.id === draftId)?.draft;
      if (!saved && !isDryRun(parsed)) fail("NOT_FOUND", `class ${nid} has no saved draft ${draftId}${drafts.length ? `; its drafts: ${drafts.map((one) => `${one.id} (${draftSummary(one.draft)})`).join(", ")}` : ": it has no saved drafts"}`, [`Run \`${BIN} feed drafts ${classArg(nid)}\``]);
    }
    // A dry run reads no draft either: what the draft gives shows as a placeholder.
    const draftWhenSent = draftId !== undefined && isDryRun(parsed);
    const fromDraft = (what: string) => `<the draft's ${what}, read when sent>`;
    const form = saved
      ? draftFields(saved, nid)
      : draftWhenSent
        ? { summary: fromDraft("summary"), content: fromDraft("details"), editor: fromDraft("editor"), folders: [fromDraft("folders")], type: fromDraft("type"), anonymous: fromDraft("anonymity"), who: audienceOf(parsed) }
        : undefined;
    const summary = flagString(parsed, "summary")?.trim() || form?.summary;
    if (!summary) usage("a new post needs --summary", [`Run \`${BIN} post-write create --help\``]);
    const subject = draftId && !flagString(parsed, "summary")?.trim() && !saved ? summary : storedSummary(summary);
    const given = flagList(parsed, "folders");
    if (!given.length && !(form?.folders ?? []).length) noFolder(nid);
    // The class page: its folders, the account's groups and its id. Asked now, not the kept page: whether the account is in a group decides whether the post may be sent.
    const page = allGroups ?? (await readClassPage(nid, true));
    const folders = given.length || saved ? await classFolders(nid, given.length ? given : (form?.folders ?? []), page) : (form?.folders ?? []);
    const type = flagString(parsed, "type") ?? form?.type ?? "question";
    const editor = editorOf(parsed) ?? form?.editor ?? "md";
    let who = flagList(parsed, "to").length ? audienceOf(parsed) : (form?.who ?? audienceOf(parsed));
    const groups = page.groups;
    if (who.kind === "group") {
      // "All my groups" posts to every group of the class, the account's or not (qa bundle).
      who = { ...who, group: allGroups ? classGroup(page, who.groupRef ?? "") : ownGroup(page, who.groupRef ?? "") };
    }
    const text = bodyText(parsed);
    const files = await uploads(parsed, nid);
    const content = text === undefined && form?.content ? appendLinks(form.content, editor, files) : stored(text ?? "", editor, files);
    const config: Dict | string = who.kind !== "class" ? { feed_groups: who.kind === "group" ? str(who.group?.id) : recipients(who, nid, page.me.id) } : draftWhenSent && !flagList(parsed, "to").length ? fromDraft("recipients ({} for the entire class)") : {};
    const body: Dict = {
      nid,
      type,
      subject,
      content,
      editor,
      anonymous: flagString(parsed, "anonymous") ?? form?.anonymous ?? "no",
      client_time: clientTime(),
      status: "active",
      ...(draftId ? { draftId } : {}),
      config,
      folders,
    };
    const to = draftWhenSent && !flagList(parsed, "to").length ? "to the draft's recipients" : toPhrase(who);
    const sets: State = { type, summary: htmlText(subject), details: detailsOf(content), folders: folderWords(folders) };
    const what = draftWhenSent ? `saved draft ${draftId}` : `a new ${type} "${summary}"`;
    return {
      target: `class ${nid}`,
      effect: `post ${what} ${to}${files.length ? ` with ${files.map((file) => file.name).join(", ")}` : ""}`,
      operation: "post-write-create",
      input: { body: { ...body } },
      sets,
      whole: true,
      after: (answer) => {
        const post = dict(answer);
        if (!str(post.id)) return undefined;
        // The answer of a new private post says status "active"; its recipients are in config.feed_groups.
        // The site files a group's post under the group's own folder as well.
        sets.folders = foldersAsked(folders, post.folders, who.group?.name);
        sets.post_to = audienceAsked(who, dict(config).feed_groups, post, nid, groups);
        return { ...postState(post, nid, groups), details: readBack(current(post).content, content), ...(files.length ? { attached: files.map((file) => file.name).join(", ") } : {}), id: str(post.id), url: postUrl(nid, post.nr) };
      },
      done: `posted a new ${type} ${who.kind === "group" ? `to the group "${who.group?.name}" of` : "in"} class ${nid}`,
      check: `${BIN} post-read view <number> ${classArg(nid)}`,
      help: [
        `Run \`${BIN} post-read view <number> ${classArg(nid)}\` to see it`,
        `Run \`${BIN} post-write edit <number> ${classArg(nid)} --summary <text>\` to edit it, \`${BIN} post-write delete <number> ${classArg(nid)}\` to delete it`,
      ],
    };
  },
});

/** The class as `--to group:all` read it, for its one post per group: one page read, not one per post. */
let allGroups: ClassPage | undefined;

/** `--to group:all`: the page's "All my groups" posts once to every group of the class, one request each; it is offered to an account in more than one group. */
const createCommand: Command = {
  spec: create.spec,
  run: async (parsed) => {
    const one = withAnswerIds(create);
    if (!isAllGroups(audienceOf(parsed)) || isDryRun(parsed)) return one.run(parsed);
    const nid = classOf(parsed).value;
    const page = await readClassPage(nid, true);
    if (page.mine.length < 2) {
      fail("FORBIDDEN", `the account is in ${page.mine.length === 1 ? "one group" : "no group"} of class ${nid}: the page offers "All my groups" only to an account in more than one`, [`Run \`${BIN} class-extra groups ${classArg(nid)}\``]);
    }
    const posts: Output[] = [];
    allGroups = page;
    try {
      for (const group of page.groups) posts.push(await one.run({ ...parsed, flags: { ...parsed.flags, to: [`group:${group.id}`] } }));
    } finally {
      allGroups = undefined;
    }
    return { posted: `${posts.length} posts, one per group of class ${nid} (All my groups)`, posts };
  },
};

// ---------------------------------------------------------------------------------------------
// post-edit

const edit = defineWrite(api, {
  spec: {
    path: "post-write edit",
    summary: "Edit a post (Edit, Submit): its summary, details or folders; the site keeps the earlier text as a version in the Question History",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, SUMMARY_FLAG, { ...BODY_FLAG, desc: "The new details, in the post's own editor (Markdown for a Markdown post, HTML for a rich text one) unless --editor" }, BODY_FILE_FLAG, TEXT_FLAG, { ...FOLDERS_FLAG, desc: "The new folders (they replace the old ones), comma-separated; a subfolder is parent/child" }, EDITOR_FLAG, { name: "empty-body", type: "boolean", desc: "Empty the details: an empty --body is refused without it" }, { ...ATTACH_FLAG, desc: "Upload this file and link it at the end of the details; repeat for more" }],
    notes: [
      "Two requests: the post is read (the edit sends the whole post with its version number), then saved; each --attach file is one upload more",
      "What is not given stays as it is: a private or group post keeps its recipients, a post on the reading list stays on it with its options",
      "Saving an edit marks the post read for this account (the site does that, as on the page)",
    ],
    examples: [`${BIN} post-write edit 8 --class <id> --summary "deneme (düzenlendi)"`, `${BIN} post-write edit 8 --body "yeni metin" --folders hw1,other`, `${BIN} post-write edit 8 --attach ./deneme.txt --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const summary = flagString(parsed, "summary")?.trim();
    const text = bodyText(parsed);
    const folders = await classFolders(nid, flagList(parsed, "folders"));
    if (summary === undefined && text === undefined && !folders.length && !flagList(parsed, "attach").length) usage("nothing to change: give --summary, --body, --body-file, --folders or --attach", [`Run \`${BIN} post-write edit --help\``]);
    if (summary === "") usage("--summary cannot be empty");
    if (text !== undefined && !text.trim() && !flagList(parsed, "attach").length && !flagBool(parsed, "empty-body")) {
      usage(`the new details are empty${flagString(parsed, "body") === "" ? " (--body \"\", as an unset shell variable gives it)" : ""}: saving them would empty the post`, ["Add --empty-body to empty it on purpose, or leave --body out to keep the details as they are"]);
    }
    const subject = summary === undefined ? undefined : storedSummary(summary);
    if (isDryRun(parsed)) {
      const editor = editorOf(parsed);
      const files = await uploads(parsed, nid);
      const links = files.length ? `, then links to ${files.map((file) => file.name).join(", ")}` : "";
      const details = text === undefined ? (files.length ? `<the post's details as they are${links}>` : WHEN_SENT) : editor ? stored(text, editor, files) : `<${JSON.stringify(text)} in the post's editor (inside <md> for a Markdown post)${links}>`;
      return dryPlan(nid, ref, `save a new version of ${labelOf(ref)}${summary !== undefined ? ` with the summary "${summary}"` : ""}`, "post-write-update", {
        cid: idWhenSent(ref), type: WHEN_SENT, subject: subject ?? WHEN_SENT, content: details, anonymous: WHEN_SENT, editor: editor ?? WHEN_SENT,
        revision: "<the post's number of versions, read when sent>", must_read: "<true with its options for a post on the reading list, else false; read when sent>", config: "<{}; {feed_groups: its recipients} for a private post>",
        folders: folders.length ? folders : WHEN_SENT, visibility: '<"all" for a post to the entire class, the group\'s id for a group post; left out for a private one>',
      });
    }
    const post = await openPost(nid, ref);
    const top = current(post);
    const editor = editorOf(parsed) ?? (str(dict(post.config).editor) || "rte");
    const [files, groups] = await Promise.all([uploads(parsed, nid), groupsFor(post, nid)]);
    const content = text === undefined ? appendLinks(str(top.content), editor, files) : stored(text, editor, files);
    const body: Dict = {
      cid: str(post.id),
      type: str(post.type),
      subject: subject ?? str(top.subject),
      content,
      anonymous: str(top.anon, "no"),
      editor,
      revision: versions(post),
      ...keptReadingList(post),
      ...keptAudience(post),
      folders: folders.length ? folders : strings(post.folders),
    };
    const before = postState(post, nid, groups);
    const wanted: State = { ...before, summary: htmlText(body.subject), details: detailsOf(content), folders: folderWords(body.folders) || "(none)" };
    const label = `@${num(post.nr)}`;
    const groupFolder = groups.find((one) => one.id === groupIdOf(post))?.name;
    const sets: State = { post_to: str(before.post_to), summary: str(wanted.summary), details: str(wanted.details), folders: str(wanted.folders) };
    return {
      target: postName(post, nid),
      effect: `save a new version of ${label}${summary !== undefined ? ` with the summary "${summary}"` : ""}`,
      operation: "post-write-update",
      input: { body },
      sets,
      read: firstThen(before, async () => postState(await openPost(nid, str(post.id)), nid, groups)),
      noop: (now) => (now.summary === wanted.summary && now.details === wanted.details && now.folders === wanted.folders && str(top.content) === content ? `${label} already reads so` : undefined),
      after: (answer) => {
        const now = updated(answer, label, nid);
        sets.folders = foldersAsked(strings(body.folders), now.folders, groupFolder);
        return { ...postState(now, nid, groups), details: readBack(current(now).content, content) };
      },
      done: `edited ${label} in class ${nid}`,
      check: `${BIN} post-read view ${num(post.nr)} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-read history ${num(post.nr)} ${classArg(nid)}\` for every version`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// post-delete

const remove = defineWrite(api, {
  spec: {
    path: "post-write delete",
    summary: "Delete a post (Post Actions, Delete); it leaves the feed with its answers and followups",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG],
    notes: [
      "Two requests: the post is read (for its id and to name it), then deleted. The site answers a delete of a post that is already gone like a success, so the command looks first",
      "The site keeps no way to bring a deleted post back",
    ],
    examples: [`${BIN} post-write delete 8 --class <id>`, `${BIN} post-write delete <post id> --class <id> --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    if (isDryRun(parsed)) {
      return { target: `${labelOf(ref)} in class ${nid}`, effect: `delete ${labelOf(ref)}`, operation: "post-write-delete", input: { body: { cid: idWhenSent(ref) } }, done: "" };
    }
    const post = await openPost(nid, ref);
    const label = `@${num(post.nr)}`;
    return {
      target: postName(post, nid),
      effect: `delete ${label}`,
      operation: "post-write-delete",
      input: { body: { cid: str(post.id) } },
      read: firstThen({ status: str(post.status) }, async () => ({ status: str(dict(await siteApi.call("post-get", { body: { cid: str(post.id), nid, student_view: null } })).status) })),
      noop: showsBefore,
      after: (answer) => (answer === "OK" ? { status: "deleted" } : undefined),
      done: `deleted ${label} of class ${nid}`,
      check: `${BIN} feed --class ${nid}`,
      help: [`Run \`${BIN} feed --class ${nid}\` to see the feed without it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// post-draft-save, post-draft-delete: the New Post form's drafts (the Drafts bucket of the feed)

/** What a saved draft holds, in the terms of `post-write create`. */
function draftFields(draft: Dict, nid: string): { summary: string; content: string; editor: string; folders: string[]; type: string; anonymous: string; who: Audience } {
  return {
    summary: str(dict(draft.txt).post_summary),
    content: str(draft.content),
    editor: str(draft.editorType, "md"),
    folders: strings(draft.folders),
    type: draftType(draft),
    anonymous: str(dict(draft.txt).new_post_anonymity, "no"),
    who: draftAudience(draft, nid),
  };
}

const draftSave = defineWrite(api, {
  spec: {
    path: "post-write draft-save",
    summary: "Save the New Post form as a draft (Save Draft): it waits in the Drafts bucket of the feed; with --draft it replaces that draft",
    flags: [CLASS_FLAG, TYPE_FLAG, SUMMARY_FLAG, BODY_FLAG, BODY_FILE_FLAG, TEXT_FLAG, FOLDERS_FLAG, EDITOR_FLAG, TO_FLAG, ANON_FLAG, { name: "draft", type: "string", value: "<id>", desc: "Save over this draft (its id, as `feed drafts` lists it) instead of making a new one" }],
    notes: [
      "One request (the class page first for a group); the site answers the draft's id. A draft holds the whole form: give every field again when saving over one",
      "Nobody else sees a draft; `post-write create --draft <id>` posts it",
    ],
    examples: [`${BIN} post-write draft-save --class <id> --summary "deneme taslak" --body "deneme" --folders other`, `${BIN} post-write draft-save --draft <draft id> --summary "deneme taslak 2"`],
  },
  noDiff: `Piazza's answer names the draft: \`${BIN} feed drafts\` shows the drafts before and after`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const summary = flagString(parsed, "summary")?.trim() ?? "";
    const text = bodyText(parsed) ?? "";
    const editor = editorOf(parsed) ?? "md";
    if (!summary && !text) usage("a draft needs --summary or --body", [`Run \`${BIN} post-write draft-save --help\``]);
    const type = flagString(parsed, "type") ?? "question";
    let who = audienceOf(parsed);
    if (isAllGroups(who)) usage("a draft goes to one group: `--to group:<name>`");
    if (who.kind === "group") who = { ...who, group: isDryRun(parsed) ? { id: `<id of group "${who.groupRef}", read when sent>`, name: who.groupRef ?? "" } : ownGroup(await readClassPage(nid, true), who.groupRef ?? "") };
    const id = flagString(parsed, "draft");
    if (summary) storedSummary(summary);
    const folders = await classFolders(nid, flagList(parsed, "folders"));
    const draft = draftForm({ nid, type, summary, content: text ? stored(text, editor) : "", editor, folders, who, anonymous: flagString(parsed, "anonymous") ?? "no", ...(id ? { id } : {}) });
    return {
      target: `the Drafts of class ${nid}${id ? `, draft ${id}` : ""}`,
      effect: `${id ? `replace draft ${id} with` : "save a new draft:"} ${type} "${summary || "(no summary)"}"`,
      operation: "draft-save",
      input: { body: { nid, draft } },
      after: (answer) => (typeof answer === "string" && answer ? { draft: answer, type, summary: summary || "(no summary)", details: preview(text) || "(empty)", folders: folderWords(folders) || "(none)", post_to: toWords(who) } : undefined),
      done: id ? `saved over draft ${id} in class ${nid}` : `saved a new draft in class ${nid}`,
      check: `${BIN} feed drafts ${classArg(nid)}`,
      help: [`Run \`${BIN} feed drafts ${classArg(nid)}\` to see the drafts`, `Run \`${BIN} post-write create --draft <id> ... ${classArg(nid)}\` to post it, \`${BIN} post-write draft-delete <id> ${classArg(nid)}\` to delete it`],
    };
  },
});

const draftDelete = defineWrite(api, {
  spec: {
    path: "post-write draft-delete",
    summary: "Delete a saved post draft (Drafts bucket, trash, Yes)",
    positionals: [{ name: "draft", desc: "The draft's id, as `feed drafts` lists it", required: true }],
    flags: [CLASS_FLAG],
    notes: ["Two requests: the drafts are read (the site answers a delete of a draft that does not exist like a success), then the draft is deleted"],
    examples: [`${BIN} post-write draft-delete <draft id> --class <id>`, `${BIN} post-write draft-delete <draft id> --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const id = String(parsed.positionals[0]).trim();
    if (!/^[a-z0-9]{6,30}$/.test(id)) usage(`'${id}' is not a draft id`, [`Run \`${BIN} feed drafts ${classArg(nid)}\` for the ids`]);
    const input = { body: { id, nid } };
    if (isDryRun(parsed)) return { target: `draft ${id} in class ${nid}`, effect: `delete draft ${id}`, operation: "post-write-draft-delete", input, done: "" };
    const drafts = await savedDrafts(nid);
    const hit = drafts.find((one) => one.id === id);
    if (!hit) fail("NOT_FOUND", `class ${nid} has no saved draft ${id}${drafts.length ? `; its drafts: ${drafts.map((one) => `${one.id} (${draftSummary(one.draft)})`).join(", ")}` : ": it has no saved drafts"}`, [`Run \`${BIN} feed drafts ${classArg(nid)}\``]);
    return {
      target: `draft ${id} "${draftSummary(hit.draft)}" in class ${nid}`,
      effect: `delete draft ${id}`,
      operation: "post-write-draft-delete",
      input,
      read: firstThen({ draft: "saved" }, async () => ({ draft: (await savedDrafts(nid)).some((one) => one.id === id) ? "saved" : "deleted" })),
      noop: showsBefore,
      after: (answer) => (answer === "OK" ? { draft: "deleted" } : undefined),
      done: `deleted draft ${id} of class ${nid}`,
      check: `${BIN} feed drafts ${classArg(nid)}`,
      help: [`Run \`${BIN} feed drafts ${classArg(nid)}\` to see the drafts left`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// post-autosave: the editor's own server-side draft of what is being written in a post

const EDITOR_DRAFT: Record<string, string> = { post: "self", followup: "followup", "students-answer": "s_answer", "instructors-answer": "i_answer" };
const EDITOR_WORD: Record<string, string> = { self: "the post's edit", followup: "a new followup", s_answer: "the students' answer", i_answer: "the instructors' answer" };

/** The editor's drafts the post holds (`drafts`: {self | followup | s_answer | i_answer: {body, revision, editor, created_at}}). */
const editorDraft = (post: Dict, kind: string): string => {
  const draft = dict(dict(post.drafts)[kind]);
  return draft.body === undefined || draft.body === null ? "none" : `saved: ${preview(htmlText(draft.body), 120) || "(empty)"}`;
};

const editDraft = defineWrite(api, {
  spec: {
    path: "post-write edit-draft",
    summary: "Save or discard the editor's draft of an edit in progress (the post editor, a new followup, an answer): the site keeps it and the page's editor opens with it",
    positionals: [POST_ARG],
    flags: [
      CLASS_FLAG,
      { name: "for", type: "string", value: "<what>", choices: Object.keys(EDITOR_DRAFT), default: "post", desc: "Which editor: post (Edit of the post), followup (a new followup), students-answer, instructors-answer" },
      { ...BODY_FLAG, desc: "The text the editor holds (Markdown with --editor md)" },
      BODY_FILE_FLAG, TEXT_FLAG,
      { name: "discard", type: "boolean", desc: "Discard the draft instead (Cancel, Delete edit)" },
      EDITOR_FLAG,
    ],
    notes: [
      "Two requests: the post is read (the draft carries the version it was written on, and the post shows the drafts it holds), then the draft is saved or discarded",
      "Opening the post marks it read, as opening its editor on the page does",
    ],
    examples: [`${BIN} post-write edit-draft 8 --class <id> --body "deneme yarım düzenleme"`, `${BIN} post-write edit-draft 8 --for followup --body "deneme takip taslağı"`, `${BIN} post-write edit-draft 8 --discard`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const kind = EDITOR_DRAFT[flagString(parsed, "for") ?? "post"] ?? "self";
    const discard = flagBool(parsed, "discard");
    const text = bodyText(parsed);
    if (discard === (text !== undefined)) usage(discard ? "give --discard or --body, not both" : "give the draft's text with --body (or --body-file), or --discard", [`Run \`${BIN} post-write edit-draft --help\``]);
    if (isDryRun(parsed)) {
      const editor = editorOf(parsed);
      const body = text === undefined ? null : editor ? stored(text, editor) : `<${JSON.stringify(text)} in the editor's format (inside <md> for Markdown)>`;
      return dryPlan(nid, ref, discard ? `discard the editor's draft of ${EDITOR_WORD[kind]}` : `keep "${preview(text ?? "", 80)}" as the editor's draft of ${EDITOR_WORD[kind]}`, "post-write-autosave", {
        network_id: nid, cid: idWhenSent(ref), type: kind, revision: kind === "followup" ? 0 : "<the number of versions it was written on, read when sent>", editor: editor ?? WHEN_SENT, body,
      });
    }
    const post = await openPost(nid, ref);
    const label = `@${num(post.nr)}`;
    const answer = kind === "s_answer" || kind === "i_answer" ? answerOf(post, kind) : undefined;
    // The version the text was written on: the post's (or the answer's) number of versions; a new followup has none.
    const revision = kind === "self" ? versions(post) : kind === "followup" ? 0 : answer ? versions(answer) : 0;
    const editor = editorOf(parsed) ?? (str(dict((kind === "self" ? post : answer ?? {}).config).editor) || "md");
    const kept = text === undefined ? null : stored(text, editor);
    const before = { draft: editorDraft(post, kind) };
    return {
      target: `the editor of ${EDITOR_WORD[kind]} on ${postName(post, nid)}`,
      effect: discard ? `discard the editor's draft of ${EDITOR_WORD[kind]}` : `keep "${preview(text ?? "", 80)}" as the editor's draft of ${EDITOR_WORD[kind]}`,
      operation: "post-write-autosave",
      input: { body: { network_id: nid, cid: str(post.id), type: kind, revision, editor, body: kept } },
      read: firstThen(before, async () => ({ draft: editorDraft(await openPost(nid, str(post.id)), kind) })),
      noop: (now) => (discard && now.draft === "none" ? `${label} holds no draft of ${EDITOR_WORD[kind]}` : undefined),
      after: (reply) => (reply === "OK" ? { draft: kept === null ? "none" : `saved: ${preview(htmlText(kept), 120) || "(empty)"}` } : undefined),
      done: discard ? `discarded the draft of ${EDITOR_WORD[kind]} on ${label}` : `saved the draft of ${EDITOR_WORD[kind]} on ${label}`,
      help: discard ? [] : [`Run \`${BIN} post-write edit-draft ${num(post.nr)} --for ${flagString(parsed, "for") ?? "post"} --discard ${classArg(nid)}\` to discard it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// post-attach, post-files

const upload = defineWrite(api, {
  spec: {
    path: "post-write upload",
    summary: "Upload a file or image for a post, answer or followup (Insert file / image): prints its address and the link to put in a text",
    positionals: [{ name: "file", desc: "The file to upload", required: true }],
    flags: [CLASS_FLAG],
    notes: [
      "One request. The file joins the account's uploads of the class (`post-write files`); it shows in a post only where a text links it",
      "`post-write create` and `post-write edit` upload and link files themselves with --attach",
    ],
    examples: [`${BIN} post-write upload ./deneme.txt --class <id>`, `${BIN} post-write upload ./sekil.png --dry-run`],
  },
  noDiff: `a new file has no state before it: \`${BIN} post-write files\` lists it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const path = String(parsed.positionals[0]);
    const { name, type, bytes } = localFile(path, "the file to upload");
    return {
      target: `the uploads of this account in class ${nid}`,
      effect: `upload ${name} (${formatBytes(bytes.length)}, ${type})`,
      operation: "upload-file",
      input: { body: { file: bytes.toString("base64"), type, name, nid } },
      after: (answer) => {
        const file = dict(answer);
        if (!str(file.url)) return undefined;
        const one = { name: str(file.name, name), url: str(file.url), image: type.startsWith("image/") };
        return { file: one.name, url: `https://piazza.com${one.url}`, markdown_link: linkOf(one, "md"), html_link: linkOf(one, "rte") };
      },
      done: `uploaded ${name} to class ${nid}`,
      check: `${BIN} post-write files ${classArg(nid)}`,
      help: [`Put markdown_link in a Markdown text (or html_link in a rich text one), e.g. \`${BIN} post-write edit <post> --body "..." ${classArg(nid)}\``],
    };
  },
});

interface FileRow {
  id: string;
  name: string;
  size: string;
  uploaded: string;
  url: string;
}

async function fileList(nid: string): Promise<FileRow[]> {
  const answer = dict(await api.call("post-write-files", { body: { nid } }));
  return Object.entries(dict(answer[nid]))
    .map(([id, value]) => {
      const file = dict(value);
      return { id, name: str(file.name), size: formatBytes(Number(file.size) || 0), uploaded: str(file.created), url: `https://piazza.com${str(file.url)}` };
    })
    .sort((a, b) => b.uploaded.localeCompare(a.uploaded))
    .map((row) => ({ ...row, uploaded: when(row.uploaded) }));
}

const files: Command = {
  spec: {
    path: "post-write files",
    screen: "list",
    summary: "The files this account uploaded earlier in a class (the Insert file dialog's list), newest first",
    flags: [CLASS_FLAG],
    kind: "read",
    examples: [`${BIN} post-write files`, `${BIN} post-write files --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const rows = await fileList(nid);
    return listView({
      name: "files",
      noun: "file",
      view: view(`files uploaded by this account in class ${nid}`, "newest first"),
      page: classUrl(nid),
      open: "nothing: the dialog puts the chosen file into the post being written, as a link to its `url`",
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: `uploaded by this account in class ${nid}`,
      help: rows.length ? [`Run \`${BIN} post-write file-remove <id> ${classArg(nid)}\` to remove one from the list (it stays downloadable)`] : [`Run \`${BIN} post-write upload <file> ${classArg(nid)}\` to upload one`],
    });
  },
};

const fileRemove = defineWrite(api, {
  spec: {
    path: "post-write file-remove",
    summary: "Remove a file from this account's uploads of a class (Insert file dialog, Remove); it stays downloadable where a post links it",
    positionals: [{ name: "file", desc: "The file's id or its name, as `post-write files` lists it", required: true }],
    flags: [CLASS_FLAG],
    notes: ["Two requests: the list is read (the site answers a removal of a file not in it like a success), then the file is removed"],
    examples: [`${BIN} post-write file-remove <file id> --class <id>`, `${BIN} post-write file-remove deneme.txt --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = String(parsed.positionals[0]).trim();
    if (isDryRun(parsed)) return { target: `file ${wanted} in class ${nid}`, effect: `remove ${wanted} from the uploads`, operation: "post-write-file-remove", input: { body: { nid, fid: /^[a-z0-9]{10,20}$/.test(wanted) ? wanted : `<id of ${wanted}, read when sent>` } }, done: "" };
    const rows = await fileList(nid);
    const hits = rows.filter((row) => row.id === wanted || row.name === wanted);
    if (!hits.length) fail("NOT_FOUND", `this account has no uploaded file '${wanted}' in class ${nid}${rows.length ? `; its files: ${rows.map((row) => `${row.id} ${row.name}`).join(", ")}` : ": it has uploaded none"}`, [`Run \`${BIN} post-write files ${classArg(nid)}\``]);
    if (hits.length > 1) usage(`${hits.length} uploaded files are named '${wanted}': give the id (${hits.map((row) => `${row.id}, ${row.uploaded}`).join("; ")})`);
    const file = hits[0] as FileRow;
    return {
      target: `file ${file.id} "${file.name}" of this account in class ${nid}`,
      effect: `remove ${file.name} from the uploads`,
      operation: "post-write-file-remove",
      input: { body: { nid, fid: file.id } },
      read: firstThen({ file: "in the uploads" }, async () => ({ file: (await fileList(nid)).some((row) => row.id === file.id) ? "in the uploads" : "removed" })),
      noop: showsBefore,
      after: (answer) => (answer === "OK" ? { file: "removed" } : undefined),
      done: `removed ${file.name} from the uploads of class ${nid}`,
      check: `${BIN} post-write files ${classArg(nid)}`,
      help: [`The file is still downloadable from ${file.url}`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// post-history-hide

const history = defineWrite(api, {
  spec: {
    path: "post-write history",
    summary: "Hide or show the edit history of a post (the switch above its Question History)",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, { name: "hide", type: "boolean", desc: "Hide the history" }, { name: "show", type: "boolean", desc: "Show it again" }],
    notes: ["Two requests: the post is read (for its id and whether its history is hidden: the tag no_history), then switched", READS_POST],
    examples: [`${BIN} post-write history 8 --hide --class <id>`, `${BIN} post-write history 8 --show`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const hide = flagBool(parsed, "hide");
    if (hide === flagBool(parsed, "show")) usage("give --hide or --show");
    const ref = refOf(parsed);
    if (isDryRun(parsed)) return dryPlan(nid, ref, `${hide ? "hide" : "show"} the edit history of ${labelOf(ref)}`, "post-write-history", { cid: idWhenSent(ref), hide: hide ? "yes" : "no" });
    const post = await openPost(nid, ref);
    const label = `@${num(post.nr)}`;
    const state = (one: Dict): State => ({ edit_history: strings(one.tags).includes("no_history") ? "hidden" : "shown" });
    const want = hide ? "hidden" : "shown";
    return {
      target: postName(post, nid),
      effect: `${hide ? "hide" : "show"} the edit history of ${label}`,
      operation: "post-write-history",
      input: { body: { cid: str(post.id), hide: hide ? "yes" : "no" } },
      read: firstThen(state(post), async () => state(await openPost(nid, str(post.id)))),
      sets: { edit_history: want },
      noop: (now) => (now.edit_history === want ? `the edit history of ${label} is already ${want}` : undefined),
      after: (answer) => (answer === "OK" ? { edit_history: want } : undefined),
      done: `${hide ? "hid" : "showed"} the edit history of ${label}`,
      check: `${BIN} post-read history ${num(post.nr)} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-write history ${num(post.nr)} --${hide ? "show" : "hide"} ${classArg(nid)}\` to undo it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// post-convert-to-note

const convert = defineWrite(api, {
  spec: {
    path: "post-write convert",
    needs: ["to"],
    summary: "Convert a question to a note, or a note to a question (Post Actions, Convert Question to Note); the site keeps it as a new version",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, { name: "to", type: "string", value: "<note|question>", choices: ["note", "question"], desc: "What it becomes (required)" }],
    notes: ["Two requests: the post is read (the change sends the post with its version number), then saved with the other type", "Folders and the recipients of a private post stay as they are", "Saving it marks the post read for this account (the site does that)"],
    examples: [`${BIN} post-write convert 8 --to note --class <id>`, `${BIN} post-write convert 8 --to question`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const to = flagString(parsed, "to");
    if (!to) usage("give --to note or --to question");
    const ref = refOf(parsed);
    if (isDryRun(parsed)) {
      return dryPlan(nid, ref, `make ${labelOf(ref)} a ${to}`, "post-write-update", {
        cid: idWhenSent(ref), subject: WHEN_SENT, content: WHEN_SENT, anonymous: WHEN_SENT, type: to, editor: WHEN_SENT, revision: "<the post's number of versions, read when sent>",
      });
    }
    const post = await openPost(nid, ref);
    const top = current(post);
    const label = `@${num(post.nr)}`;
    const state = (one: Dict): State => ({ type: str(one.type), version: `${versions(one)}` });
    return {
      target: postName(post, nid),
      effect: `make ${label} a ${to}`,
      operation: "post-write-update",
      // Convert Question to Note sends this smaller form (seq 159): no folders, config, must_read or visibility.
      input: { body: { cid: str(post.id), subject: str(top.subject), content: str(top.content), anonymous: str(top.anon, "no"), type: to, editor: str(dict(post.config).editor) || "rte", revision: versions(post) } },
      read: firstThen(state(post), async () => state(await openPost(nid, str(post.id)))),
      sets: { type: to },
      noop: (now) => (now.type === to ? `${label} is already a ${to}` : undefined),
      after: (answer) => state(updated(answer, label, nid)),
      done: `made ${label} a ${to}`,
      check: `${BIN} post-read view ${num(post.nr)} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-write convert ${num(post.nr)} --to ${to === "note" ? "question" : "note"} ${classArg(nid)}\` to undo it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// post-duplicate

const duplicate = defineWrite(api, {
  spec: {
    path: "post-write duplicate",
    needs: ["of"],
    summary: "Mark a question as a duplicate of another post (Post Actions, Mark as Duplicate): the site MERGES it into that post for good",
    positionals: [{ ...POST_ARG, desc: "The duplicate: its number, its id, or its address" }],
    flags: [CLASS_FLAG, { name: "of", type: "string", value: "<post>", desc: "The post it duplicates (required): its number, id or address" }, { name: "message", type: "string", value: "<text>", desc: "Optional explanation, shown with the merged post" }],
    notes: [
      "The duplicate leaves the feed; its text, answers and followups become a followup of the other post (instructor-only followups do not carry over). Nobody can undo it",
      "One request when both posts are given by id; a post given by number is opened first to find its id (both in parallel), which marks it read",
    ],
    examples: [`${BIN} post-write duplicate 12 --of 8 --class <id> --dry-run`, `${BIN} post-write duplicate <post id> --of <other post id> --message "deneme"`],
  },
  noDiff: `two posts become one for good: \`${BIN} post-read view <post>\` shows each of them before, and the one that is left after`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const dupe = refOf(parsed);
    const of = flagString(parsed, "of");
    if (!of) usage("give the post it duplicates with --of <post>");
    const to = postRef(of);
    if (dupe === to) usage("a post cannot be a duplicate of itself");
    const byNumber = (ref: string) => /^\d+$/.test(ref);
    const resolveRef = async (ref: string): Promise<{ id: string; name: string; nr?: number }> => {
      if (!byNumber(ref) || isDryRun(parsed)) return { id: byNumber(ref) ? `<id of @${ref}, read when sent>` : ref, name: `${labelOf(ref)} in class ${nid}` };
      const post = await openPost(nid, ref);
      return { id: str(post.id), name: postName(post, nid), nr: num(post.nr) };
    };
    const [from, into] = await Promise.all([resolveRef(dupe), resolveRef(to)]);
    if (from.id === into.id) usage("a post cannot be a duplicate of itself");
    const intoLabel = into.nr ? `@${into.nr}` : labelOf(to);
    return {
      target: `${from.name}, as a duplicate of ${into.name}`,
      effect: `merge ${labelOf(dupe)} into ${intoLabel} for good`,
      operation: "post-write-duplicate",
      input: { body: { cid_dupe: from.id, cid_to: into.id, msg: flagString(parsed, "message") ?? "" } },
      after: (answer) => (answer === "OK" ? { duplicate_of: intoLabel, merged: `${labelOf(dupe)} left the feed and is now a followup of ${intoLabel}` } : undefined),
      done: `marked ${labelOf(dupe)} a duplicate of ${intoLabel}`,
      check: `${BIN} post-read view ${into.nr ?? to} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-read view ${into.nr ?? to} ${classArg(nid)}\` to see the merged followup`],
    };
  },
});

const group: Group = {
  name: "post-write",
  kind: "write",
  summary: "Write posts: new (to the class or privately), edit, delete, drafts, the editor's draft, uploads and uploaded files, history switch, convert to note, mark as duplicate",
  subcommands: { create: createCommand, edit, delete: remove, "draft-save": withAnswerIds(draftSave), "draft-delete": draftDelete, "edit-draft": editDraft, upload, files, "file-remove": fileRemove, history, convert, duplicate },
};

export default group;

