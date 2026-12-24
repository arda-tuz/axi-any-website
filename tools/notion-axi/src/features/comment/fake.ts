import { dict, dicts, list, str, type Dict } from "axi-site-kit";
import type { Fake } from "axi-site-kit/testing";
import { args, desk, last, missing, newId, refused, said, type Desk } from "../block/fake.ts";
import { toRich } from "../block/inline.ts";

/** Comments as Notion keeps them: records in a discussion, which hangs on a page, a block or some words of one. */
export default function install(fake: Fake): Desk {
  const world = desk(fake, "comment");
  const { get, put, on, user, page, all } = world;
  const words = (rich: unknown): string => list(rich).map((piece) => str(list(piece)[0])).join("");
  const thread = (parent: string, context?: unknown): Dict => {
    const block = get("block", parent) as Dict;
    const made = put("discussion", { id: newId(), version: 1, parent_id: block.id, parent_table: "block", resolved: false, comments: [], type: "default", space_id: world.space, ...(context ? { context } : {}) });
    block.discussions = [...list(block.discussions), made.id];
    return made;
  };
  const say = (discussion: Dict, markdown: string, files: string[] = []): Dict => {
    const content = files.map((one) => world.make("file", page, { properties: { title: [[str(world.uploads.get(one)?.filename)]], source: [[`attachment:${newId()}:${str(world.uploads.get(one)?.filename)}`]] } }).id);
    const made = put("comment", { id: newId(), version: 1, parent_id: discussion.id, parent_table: "discussion", text: toRich(markdown), created_time: 1767298900000, last_edited_time: 1767298900000, alive: true, created_by_table: "notion_user", created_by_id: user, space_id: world.space, ...(content.length ? { content } : {}) });
    (discussion.comments as unknown[]).push(made.id);
    return made;
  };
  const person = { object: "user", id: user };
  // Not held to the captured shape: `parent` names a page or a block, as the comment stands.
  const answer = (comment: Dict): Dict => ({
    object: "comment", id: comment.id, parent: { type: "page_id", page_id: page }, discussion_id: comment.parent_id, created_time: "2026-12-24T21:00:00.000Z", last_edited_time: "2026-12-24T21:00:00.000Z", created_by: person,
    rich_text: comment.alive === false ? [] : list(comment.text).map((piece) => ({ type: "text", text: { content: list(piece)[0], link: null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, plain_text: list(piece)[0], href: null })),
    display_name: { type: "user", resolved_name: "Sample Reader" }, original_content_deleted: comment.alive === false, has_pending_attachments: false, request_id: newId(),
  });
  on("rest-comment-create", ({ body }) => {
    const { discussion_id, parent, markdown, attachments } = dict(body);
    const files = dicts(attachments).map((one) => str(one.file_upload_id));
    const lost = files.find((one) => world.uploads.get(one)?.status !== "uploaded");
    if (lost) return missing("file_upload", lost);
    const place = str(dict(parent).block_id);
    if (!discussion_id && !get("block", place)) return missing("block", place);
    const discussion = discussion_id ? get("discussion", str(discussion_id)) : (all("discussion").find((one) => one.parent_id === place && one.type === "default" && !one.context && !one.resolved) ?? thread(place));
    if (!discussion) return missing("discussion", str(discussion_id));
    return { body: answer(say(discussion, str(markdown), files)), unchecked: true };
  });
  on("rest-comment-update", (request) => {
    const comment = get("comment", last(request));
    if (!comment || comment.alive === false) return missing("comment", last(request));
    comment.text = toRich(str(dict(request.body).markdown));
    return { body: answer(comment), unchecked: true };
  });
  on("rest-comment-delete", (request) => {
    const comment = get("comment", last(request));
    if (!comment || comment.alive === false) return missing("comment", last(request));
    comment.alive = false;
    return { body: answer(comment), unchecked: true };
  });
  on("mcp-comment-create", (request) => {
    const { selection_with_ellipsis, markdown } = args(request);
    const [start = "", end = ""] = str(selection_with_ellipsis).split("...");
    const block = all("block").find((one) => one.alive !== false && words(one.properties?.title).includes(start) && words(one.properties?.title).includes(end));
    if (!block) return refused(`Could not find "${str(selection_with_ellipsis)}" in the page.`);
    const comment = say(thread(str(block.id), [[start]]), str(markdown));
    return said({ result: { status: "success", id: comment.id, discussion_id: comment.parent_id } });
  });
  return world;
}
