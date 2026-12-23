import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, CEM, COMMENT, DAY, deskOf, idIn, kept, NOTE, plain, REPLY, tree, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** What hangs on a note: replies on two pages, who liked and restacked it, and every change of it. */
export default function install(fake: Fake): Substack {
  const { world, read, write } = deskOf(fake);
  const reactor = (id: number, handle = true): Json => {
    const { handle: name, ...one } = world.by(id);
    return { ...one, ...(handle ? { handle: name } : {}), is_following: world.following.has(id), is_subscribed: false, ...(world.people[id].publication ? { primary_publication: { ...world.short(world.people[id].publication), user_id: id } } : {}), writes: "" };
  };
  read("note-replies", (request) => {
    if (request.path.split("/").at(-2) !== String(NOTE)) return { commentBranches: [], nextCursor: null, automodHiddenBranches: [] };
    // The first page: a reply with an answer below it. The second: one more.
    const below = { ...world.note(REPLY), id: 712, user_id: BO, name: "Bo Sails", handle: "bo_sails", body_json: tree("I thought so"), body: "I thought so", ancestor_path: `${NOTE}.${REPLY}` };
    const other = { ...world.note(REPLY), id: 713, body_json: tree("Pine floats too"), body: "Pine floats too" };
    return request.query.cursor ? { commentBranches: [{ comment: other, descendantComments: [] }], nextCursor: null } : { commentBranches: [{ comment: world.note(REPLY), descendantComments: [{ type: "comment", comment: below }] }], nextCursor: "r2", automodHiddenBranches: [{}] };
  });
  // A text in the reader's own language is refused without a word.
  read("note-translation", ({ path }) => path.includes(`c-${COMMENT}`) ? { status: 422, body: { error: "" } } : ({ item: { ...world.noteItem(NOTE), comment: { ...world.note(NOTE), translation: { en: { body_json: tree("Which wood floats best? (translated)") } } } } }));
  // Substack leaves the handle out here.
  read("note-likers", () => [reactor(ANN, false), reactor(BO, false)]);
  // Two lists, as on the site: the restacks with words, by pages, and everybody who restacked, those with words among them.
  const worded = (id: number, user_id: number, text: string): Json => ({ ...world.noteItem(NOTE), comment: { ...world.note(NOTE), ...world.by(user_id), id, user_id, body_json: tree(text), body: text, reaction_count: 0, children_count: 0, restacks: 0, attachments: [] } });
  read("note-restacks", ({ query }) => (query.cursor ? { items: [worded(715, BO, "Mine is oak")], nextCursor: null } : { items: [worded(714, ANN, "Good question")], nextCursor: "more" }));
  read("note-restackers", () => [reactor(ANN, false), reactor(CEM, false), reactor(BO, false)]);
  read("note-stats", () => ({ lastUpdatedAt: DAY(20), cards: [{ type: "note", cardId: "a" }, { type: "traffic", cardId: "b", title: "Views", value: 41 }] }));
  const at = (request: { path: string }, back = 1): string => `c-${request.path.split("/").at(-1 - back)?.replace("c-", "")}`;
  const change = (request: Json): Json => {
    const id = idIn(request);
    const { replyMinimumRole } = request.body;
    const bodyJson = kept(request.body.bodyJson);
    Object.assign(world.notes[id], { body_json: bodyJson, edited_at: DAY(21), ...(replyMinimumRole ? { reply_minimum_role: replyMinimumRole } : {}) });
    return { ...world.note(id), body: plain(bodyJson) };
  };
  write("note-edit", change);
  write("comment-edit", (request) => ({ edited: change(request) }));
  write("note-delete", (request) => void delete world.notes[idIn(request)]);
  write("note-vote", (request) => {
    const poll = world.notes[NOTE].attachments[0];
    const { optionId } = request.body as Json;
    poll.myVoteOptionId = optionId;
    poll.options.find((one: Json) => one.id === optionId).votes++;
    poll.totalVotes++;
    return poll;
  });
  write("note-like", (request) => void world.liked.add(at(request)));
  write("note-unlike", (request) => void world.liked.delete(at(request)));
  write("note-restack", ({ body }) => void world.restacked.add(`c-${(body as Json).commentId}`));
  write("note-unrestack", ({ body }) => void world.restacked.delete(`c-${(body as Json).commentId}`));
  for (const id of ["note-save", "note-unsave", "note-mute", "note-unmute"]) write(id);
  return world;
}
