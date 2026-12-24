import type { Fake } from "axi-site-kit/testing";
import { ANN, CEM, CLIP, cursor, deskOf, MINT, SAGE, SHIP, SOON, LIVE, THEIRS, type Json, type YouTube } from "../../../test/e2e/youtube.ts";

/** The results: rows of every kind, a shelf, an advertisement between them, and a second part. */
export default function install(fake: Fake): YouTube {
  const { world, read } = deskOf(fake);
  const part = (rows: Json[], more?: string): Json[] => [{ itemSectionRenderer: { contents: rows } }, ...(more ? [cursor(more)] : [])];
  const page = (rows: Json[], more?: string): Json => ({ contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: part(rows, more) } } } } });
  read("search", ({ query, continuation }) => {
    if (continuation) return { onResponseReceivedCommands: [{ appendContinuationItemsAction: { continuationItems: part([world.row(SAGE), world.row(SOON)]) } }] };
    if (/nothing/.test(query)) return { ...page([{ backgroundPromoRenderer: { title: { runs: [{ text: "No results found" }] } } }]), estimatedResults: "0" };
    const spelt = /mnit/.test(query) ? [{ showingResultsForRenderer: { showingResultsFor: { runs: [{ text: "Showing results for" }] }, correctedQuery: { runs: [{ text: "mint" }] } } }] : [];
    return { ...page([...spelt, { adSlotRenderer: { adSlotMetadata: {} } }, world.channel(ANN), world.row(MINT), { shelfRenderer: { title: { simpleText: "People also watched" }, content: { verticalListRenderer: { items: [world.row(SHIP), world.row(LIVE)] } } } }, world.list(THEIRS), { gridShelfViewModel: { header: { gridShelfHeaderViewModel: { title: { content: "Shorts" } } }, contents: [world.short(CLIP)] } }, world.channel(CEM)], "results:2"), estimatedResults: "48120" };
  });
  fake.handle("suggest", ({ query }) => ({ body: [query.q, /zz/.test(String(query.q)) ? [] : [[`${query.q}ing`, 0, [512]], [`${query.q} & tea`, 0, [512]]], { k: 1 }] }));
  return world;
}
