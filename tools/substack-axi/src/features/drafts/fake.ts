import type { Fake } from "axi-site-kit/testing";
import { DAY, deskOf, idIn, kept, ME, missing, plain, tree, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** Two drafts: one with a picture, one that Substack will publish at a time. */
export const [PLAIN, TIMED] = [751, 752] as const;
export default function install(fake: Fake): Substack {
  const { world, read, write } = deskOf(fake);
  const draft = (id: number, text: string, more: Json = {}): Json => ({ id, user_id: ME, name: "Sample Reader", body: text, body_json: tree(text), type: "feed", status: "draft", date: DAY(18), reply_minimum_role: "everyone", trigger_at: null, attachments: [], ...more });
  world.drafts = { [PLAIN]: draft(PLAIN, "Half a thought", { attachments: [{ id: "img-7", type: "image", imageUrl: "https://files.example/pot.png", imageWidth: 40, imageHeight: 30 }] }), [TIMED]: draft(TIMED, "For later", { trigger_at: "2099-01-15T09:30:00.000Z", reply_minimum_role: "only_me" }) };
  read("drafts", ({ query }) => {
    const all = Object.values(world.drafts);
    return query.cursor ? { drafts: all.slice(1), hasMore: false, nextCursor: null } : { drafts: all.slice(0, 1), hasMore: all.length > 1, nextCursor: all.length > 1 ? "b" : null };
  });
  read("draft", (request) => {
    const id = idIn(request);
    return world.drafts[id] ? { draft: world.drafts[id] } : missing(id);
  });
  write("draft-edit", (request) => {
    const { trigger_at, replyMinimumRole, ...sent } = request.body as Json;
    const bodyJson = kept(sent.bodyJson);
    // As Substack does it: what is not sent is gone, the time too.
    return Object.assign(world.drafts[idIn(request)], { body: plain(bodyJson), body_json: bodyJson, trigger_at: trigger_at ?? null, reply_minimum_role: replyMinimumRole });
  });
  write("draft-delete", (request) => void delete world.drafts[idIn(request)]);
  return world;
}
