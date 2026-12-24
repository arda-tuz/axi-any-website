/**
 * YouTube packs choices (a sort order, a filter, the comments of a video) into a small binary form, protobuf, written in
 * base64. Making it here saves the request that would only fetch it.
 */
export type Field = [number: number, value: number | string | Field[]];

const varint = (value: number): number[] => {
  const out: number[] = [];
  for (let left = value; ; left = Math.floor(left / 128)) {
    if (left < 128) return [...out, left];
    out.push((left % 128) | 128);
  }
};
const bytes = (fields: Field[]): number[] =>
  fields.flatMap(([number, value]) => {
    if (typeof value === "number") return [...varint(number * 8), ...varint(value)];
    const inner = typeof value === "string" ? [...Buffer.from(value)] : bytes(value);
    return [...varint(number * 8 + 2), ...varint(inner.length), ...inner];
  });
/** The way YouTube writes it in its own requests: base64 for addresses, with an escaped `=`. */
export const packed = (fields: Field[]): string => encodeURIComponent(Buffer.from(bytes(fields)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"));

/** The comments below a video. `focus` puts one comment on top, as a link to a comment does. */
export const commentsOf = (video: string, newest = false, focus = ""): string =>
  packed([
    [2, [[2, video]]],
    [3, 6],
    [6, [[4, [[4, video], [6, newest ? 1 : 0], [15, 2], ...(focus ? ([[21, focus]] as Field[]) : [])]], [8, "comments-section"]]],
  ]);
/** The replies below one comment. */
export const repliesOf = (video: string, comment: string): string =>
  packed([
    [2, [[2, video]]],
    [3, 6],
    [6, [[3, [[2, comment], [4, [[1, 0]]], [6, video], [8, 1], [9, 10], [16, [[1, 1]]]]], [8, `comment-replies-item-${comment}`]]],
  ]);
export const newComment = (video: string): string => packed([[2, video], [5, [[1, 0]]], [10, 7], [45, 1], [53, 0]]);
export const newReply = (video: string, comment: string): string => packed([[2, video], [4, comment], [5, [[1, 0]]], [10, 7], [27, 0], [29, 0], [43, ""], [45, 1], [53, 0]]);
/** The window "About" of a channel: when it began, its country, all its views, its links. The page makes up a name for the window. */
export const aboutOf = (channel: string): string => packed([[80226972, [[2, channel], [3, packed([[110, [[3, [[19, [[1, "00000000-0000-2000-8000-000000000000"]]]]]]]])]]]]);
/** The page's window "Transcript" of a video. `track` is YouTube's name of the subtitles, `.en` for a person's, `a.en` for its own. */
export const transcriptOf = (video: string, track = ""): string => packed([[149, [[1, video], [3, 1], ...(track ? ([[6, track]] as Field[]) : [])]]]);
/** The page's window "Save to". */
export const savedIn = (video: string): string => packed([[111, [[1, video]]]]);
