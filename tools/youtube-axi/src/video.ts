import { dict, dicts, fail, isAxiError, list, mapLimit, str, type Dict } from "axi-site-kit";
import { ask } from "./api.ts";
import { BIN, seconds } from "./format.ts";
import { all, first, said } from "./items.ts";
import { nameOf, quoted, remember } from "./kept.ts";

/** What several commands read of a video's two answers: `player` has its facts, `next` what stands around it. */
export const around = (id: string): Promise<Dict> => ask("next", { videoId: id });
export async function facts(id: string): Promise<Dict> {
  const answer = await ask("player", { videoId: id, contentCheckOk: true, racyCheckOk: true });
  if (!str(dict(answer.videoDetails).videoId)) {
    const { reason, why } = refusal(answer);
    fail(/unavailable|removed|does not exist|terminated/i.test(reason) ? "NOT_FOUND" : "FORBIDDEN", `YouTube does not show video ${id}: ${[reason, why].filter(Boolean).join(". ")}`, [`Look for it: \`${BIN} search all "<words>"\``]);
  }
  return answer;
}
/**
 * Videos in words for a change: `<id> "<title>"`. The names come from what was printed lately; YouTube is asked only for a few
 * that are not known, which also finds an id that names nothing before anything is sent.
 */
export async function named(ids: string[]): Promise<string[]> {
  const unknown = [...new Set(ids)].filter((id) => !nameOf(id));
  if (unknown.length <= 10)
    remember(await mapLimit(unknown, 6, (id) => facts(id).then((answer) => ({ id, title: str(dict(answer.videoDetails).title) }), (error: unknown) => {
      if (isAxiError(error) && error.code === "FORBIDDEN") return { id, title: "" };
      throw error;
    })));
  return ids.map(quoted);
}
/** Why a video does not play here, in YouTube's words. */
export function refusal(answer: Dict): { reason: string; why: string } {
  const state = dict(answer.playabilityStatus);
  const status = str(state.status);
  if (status === "OK") return { reason: "", why: "" };
  const screen = first(state.errorScreen, "playerErrorMessageRenderer");
  return { reason: str(state.reason) || said(screen?.reason) || status, why: said(screen?.subreason) || list(state.messages).map(String).join(" ") };
}
export interface Track {
  language: string;
  name: string;
  made: string;
  /** YouTube's own name of it. */
  key: string;
}
export const tracksOf = (answer: Dict): Track[] =>
  dicts(dict(dict(answer.captions).playerCaptionsTracklistRenderer).captionTracks).map((track) => ({ language: str(track.languageCode), name: said(track.name), made: track.kind === "asr" ? "by YouTube from the sound" : "by a person", key: str(track.vssId) }));

export interface Chapter {
  at: string;
  title: string;
}
/** The chapters: the author's own or YouTube's, whichever the page shows. */
export function chaptersOf(answer: Dict): Chapter[] {
  const seen = new Map<string, Chapter>();
  for (const panel of all(answer, "macroMarkersListRenderer")) {
    const chapters = [...all(panel, "macroMarkersListItemRenderer")].map((one) => ({ at: said(one.timeDescription), title: said(one.title) })).filter((one) => seconds(one.at) !== undefined);
    // The page can hold two such lists, the chapters and "key moments", of which it shows one.
    if (chapters.length) return chapters.filter((one) => !seen.has(one.at) && seen.set(one.at, one));
  }
  return [];
}
/** LIKE, DISLIKE or INDIFFERENT, in words. The answer to a dislike names no state, only what was done. */
export const likeWord = (answer: unknown): string =>
  ({ LIKE: "liked", DISLIKE: "disliked", INDIFFERENT: "neither" })[str(first(answer, "likeStatusEntity")?.likeStatus)] ?? (first(answer, "runAttestationCommand")?.engagementType === "ENGAGEMENT_TYPE_VIDEO_DISLIKE" ? "disliked" : "YouTube does not say");
