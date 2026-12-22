import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, post, variablesOf } from "../../../test/e2e/timeline.ts";

/** An invented article with every kind of block and entity X was seen using, and some it was not. */
type Json = any;
export const idOf = (n: number): string => String(2000000000000000000n + BigInt(n));
export const TABLE = "| Tree | Height |\n| --- | ---: |\n| Oak | 30 |\n| Elm | 25 |";
export const CODE = "```\nif (a < b) {\n    plant(\"oak\");   // two  spaces\n}\n```";

/** `[[words|kind|value]]` inside a text becomes a range of the block; places are counted in characters. */
function block(type: string, marked: string, entities: Json[], more: Json = {}): Json {
  const out: Json = { data: {}, entity_ranges: [], inline_style_ranges: [], key: `k${entities.length}`, text: "", type, ...more };
  for (const part of marked.split(/(\[\[.*?\]\])/su)) {
    const found = /^\[\[(.*?)\|(\w+)\|?(.*)\]\]$/su.exec(part);
    const offset = [...out.text].length;
    out.text += found ? found[1] : part;
    if (!found) continue;
    const length = [...(found[1] as string)].length;
    if (found[2] === "LINK") {
      entities.push({ key: String(entities.length), value: { type: "LINK", data: { url: found[3] } } });
      out.entity_ranges.push({ key: entities.length - 1, offset, length });
    } else out.inline_style_ranges.push({ offset, length, style: found[2] });
  }
  return out;
}

export default function install(fake: Fake): Record<string, never> {
  fake.allowAnonymous(["article-picture", "article-video"]);
  const entities: Json[] = [];
  const text = (type: string, marked: string, more: Json = {}): Json => block(type, marked, entities, more);
  const atomic = (type: string, data: Json): Json => {
    entities.push({ key: String(entities.length), value: { type, data } });
    return { data: {}, entity_ranges: [{ key: entities.length - 1, offset: 0, length: 1 }], inline_style_ranges: [], key: `a${entities.length}`, text: " ", type: "atomic" };
  };
  const still = (name: string): Json => ({ __typename: "ApiImage", original_img_url: `https://pbs.twimg.com/media/${name}.jpg`, original_img_width: 1200, original_img_height: 600 });
  const blocks = [
    text("unstyled", "👩‍🚀 Trees are [[tall|Bold]] and [[our guide |LINK|https://garden.example/guide]]says why. See [[garden.example/oak|LINK|https://garden.example/oak]]."),
    text("header-one", "[[Which trees|Bold]]"),
    text("unordered-list-item", "Oak"),
    text("unordered-list-item", "Red oak", { depth: 1 }),
    text("unordered-list-item", "Elm\nin the north"),
    text("header-two", "In order"),
    text("ordered-list-item", "Dig"),
    text("ordered-list-item", "Plant"),
    atomic("MEDIA", { caption: "The valley\nin spring", media_items: [{ media_id: "11", media_category: "DraftTweetImage" }] }),
    atomic("MARKDOWN", { markdown: TABLE }),
    atomic("MARKDOWN", { markdown: CODE }),
    text("blockquote", "A tree is patient.\nSo am I."),
    atomic("DIVIDER", {}),
    atomic("TWEET", { tweet_id: idOf(2) }),
    atomic("TWEET", { tweet_id: idOf(900) }),
    atomic("MEDIA", { media_items: [{ media_id: "12", media_category: "AmplifyVideo" }] }),
    atomic("SOMETHING_NEW", { said: "words nobody expected" }),
    text("unstyled", "The last words."),
  ];
  const article = {
    title: "On trees",
    metadata: { first_published_at_secs: Date.UTC(2026, 0, 5, 10) / 1000, modified_at_secs: Date.UTC(2026, 0, 6, 10) / 1000 },
    cover_media_results: { result: { media_id: "10", media_info: still("cover") } },
    media_entities: [
      { media_id: "12", media_info: { __typename: "ApiVideo", preview_image: still("film"), variants: [["256000", "480x240"], ["2176000", "1280x640"]].map(([bit_rate, size]) => ({ content_type: "video/mp4", bit_rate: Number(bit_rate), url: `https://video.twimg.com/amplify_video/1/vid/avc1/${size}/film.mp4?tag=1` })) } },
      { media_id: "11", media_info: still("valley") },
    ],
    content_state: { blocks, entity_map: entities.reverse() },
  };
  const core = { user_results: { result: { core: { name: "Sample Writer", screen_name: "sample_writer" } } } };
  fake.handle("article-body", (request) => {
    const { restId } = variablesOf(request);
    const result = restId === idOf(1) ? { __typename: "Tweet", id: "x", core, article: { article_results: { result: article } } } : restId === idOf(2) ? { __typename: "Tweet", id: "x", core } : undefined;
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: { rest_id: restId, ...(result ? { result } : {}) } } } };
  });
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "article-post.json"));
  fake.handle("article-post", (request) => {
    const { restId } = variablesOf(request);
    const result = restId === idOf(2) ? post(shape, { id: idOf(2), by: "second_writer", name: "Second Writer", text: "A post\nin two lines", more: { media_entities2: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/inside.jpg", indices: [0, 0], original_info: { width: 10, height: 10 } }] } }) : undefined;
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: { rest_id: restId, ...(result ? { result } : {}) } } } };
  });
  return {};
}
