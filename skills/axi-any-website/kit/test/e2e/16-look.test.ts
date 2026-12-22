import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { framesFor, sheets, spoken, subtitles, type Shot } from "axi-site-kit";

/** Pictures and films on sheets, with the real ffmpeg on real files. What a site's command makes of them is tested in that site's CLI. */
let dir: string;
const file = (name: string): string => join(dir, name);
const made = (name: string, size: string, ...how: string[]): string => {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc=duration=4:size=${size}:rate=5`, ...how, file(name)]);
  return file(name);
};
const sizeOf = (path: string): number[] => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", path]).toString().trim().split(",").map(Number);

before(() => {
  dir = mkdtempSync(join(tmpdir(), "look-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("wide and tall pictures get sheets of their own, films become frames, and what cannot be read is named", async () => {
  const wide: Shot = { label: `b-1 100% "it's": \\ wide`, file: made("wide.png", "320x180", "-frames:v", "1"), width: 320, height: 180 };
  const film: Shot = { label: "b-2 film", file: made("film.mp4", "320x180"), width: 320, height: 180, seconds: 4 };
  const tall: Shot = { label: "b-3 tall", file: made("tall.png", "180x320", "-frames:v", "1"), width: 180, height: 320 };
  writeFileSync(file("broken.jpg"), "no picture");
  const out = await sheets([wide, tall, film, { label: "b-4 broken", file: file("broken.jpg") }], dir, "all");
  assert.deepEqual(out.failed, ["b-4 broken"]);
  assert.deepEqual(out.sheets, [{ path: file("all.jpg"), tiles: 1 + framesFor(4) }, { path: file("all-tall.jpg"), tiles: 1 }]);
  for (const { path } of out.sheets) assert.ok(sizeOf(path).every((side) => side > 500 && side <= 1700), String(sizeOf(path)));
  // More than one sheet holds: the next one goes on, and no sheet gets so high that a viewer shrinks it.
  const many = await sheets(Array.from({ length: 16 }, (_, i) => ({ ...wide, label: `b-${i}` })), dir, "many");
  assert.deepEqual(many.sheets.map((sheet) => sheet.tiles), [12, 4]);
  // Every shape fits into its box, whatever the number of columns makes of it.
  const shapes = ["300x200", "200x200", "1200x734", "333x271", "271x333", "500x90", "90x500"].map((size): Shot => ({ label: size, file: made(`${size}.png`, size, "-frames:v", "1"), width: Number(size.split("x")[0]), height: Number(size.split("x")[1]) }));
  for (const n of [1, 2, shapes.length]) for (const from of n === 1 ? shapes.keys() : [0]) assert.deepEqual((await sheets(shapes.slice(from, from + n), dir, "shapes")).failed, []);
  assert.deepEqual((await sheets([{ ...film, frames: 7 }], dir, "close")).sheets.map((sheet) => sheet.tiles), [7]);
  assert.deepEqual(await sheets([], dir, "none"), { sheets: [], failed: [] });
});

test("subtitles in parts become pieces of about half a minute, each with its time", () => {
  const vtt = "WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:03.000\r\n<v Ann>Hello\r\nthere\r\n\r\nWEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello there\n\n01:05.500 --> 01:07.000 align:start\nIt rains.\n\n01:00:02.000 --> 01:00:03.000\nThe end.\n";
  const lines = subtitles(vtt);
  assert.deepEqual(lines, [{ at: 1, text: "Hello there" }, { at: 65.5, text: "It rains." }, { at: 3602, text: "The end." }]);
  assert.equal(spoken(lines), "0:01 Hello there\n1:05 It rains.\n60:02 The end.");
  assert.equal(spoken([{ at: 0, text: "One," }, { at: 5, text: " two." }]), "0:00 One, two.");
});
