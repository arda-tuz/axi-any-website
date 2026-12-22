import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { asOf, downloadAll, flagBool, flagString, formatBytes, num, plural, view, type Command, type Output } from "axi-site-kit";
import { print, printer } from "../../browser-print.ts";
import { factsOf } from "../../known.ts";
import { BIN, CLASS_FLAG, classOf, people, postRef } from "../../piazza.ts";
import { MARK_READ_FLAG, openPost } from "../../post.ts";
import { userIds } from "../../post-view.ts";
import { api } from "./api.ts";

/**
 * `post-read draw`: the post as one HTML file that opens without network (src/post-html.ts), and as
 * PDF or PNG where a browser of this machine can print it (src/browser-print.ts).
 */

/** What a picture is, by its first bytes; undefined for what no browser shows as one. */
function kindOf(bytes: Buffer): string | undefined {
  const head = bytes.subarray(0, 12).toString("latin1");
  if (head.startsWith("\x89PNG")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("GIF8")) return "image/gif";
  if (head.startsWith("RIFF") && head.endsWith("WEBP")) return "image/webp";
  if (head.startsWith("BM")) return "image/bmp";
  if (head.slice(4, 8) === "ftyp" && /avi[fs]/.test(head)) return "image/avif";
  return /^\s*(?:<\?xml[\s\S]{0,400}|<!--[\s\S]{0,400})?<svg\b/i.test(bytes.subarray(0, 1000).toString("utf8")) ? "image/svg+xml" : undefined;
}

const OWN = /^https:\/\/(?:piazza\.com\/redirect\/s3\?|cdn-uploads\.piazza\.com\/)/;

/** These pictures as `data:` addresses; one that cannot be fetched, or is none, is left out. */
async function fetched(addresses: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!addresses.length) return out;
  const dir = mkdtempSync(join(tmpdir(), "pz-axi-draw-"));
  try {
    const { rows } = await downloadAll(api.client(), addresses.map((address, i) => ({ id: address, source: address, path: String(i) })), dir);
    for (const row of rows) {
      if (row.status === "failed") continue;
      const bytes = readFileSync(join(dir, row.path));
      const kind = kindOf(bytes);
      if (kind) out.set(row.id, `data:${kind};base64,${bytes.toString("base64")}`);
    }
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const draw: Command = {
  spec: {
    path: "post-read draw",
    screen: { none: "a file written on this computer: `post-read view` is the screen it draws" },
    summary: "Draw a post as one HTML file that opens without network: formulas typeset, code coloured, pictures in place, with its answers, followups and replies; also as PDF or PNG when this machine has a browser that prints",
    positionals: [{ name: "post", desc: "The post: its number (@59, 59), its id, or its address", required: true }],
    flags: [
      CLASS_FLAG,
      { name: "out", type: "string", value: "<file.html>", desc: "The file to write, replaced when it is there (default: post-<number>.html in the current folder)" },
      { name: "pdf", type: "boolean", desc: "Also a PDF, beside the HTML file under the same name" },
      { name: "png", type: "boolean", desc: "Also a picture (PNG) of the whole post, beside the HTML file under the same name" },
      { name: "external-pictures", type: "boolean", desc: "Also fetch pictures that stand on other sites (without cookies, as a browser would when it opens the post); without it their address is shown in their place" },
      MARK_READ_FLAG,
    ],
    notes: [
      "Reads the post like `post-read view` (its unread mark stays as it was), then each of its pictures. The file holds no script and asks for nothing: it can be sent or kept as it is",
      "PDF and PNG need a Chromium-family browser (Chrome, Chromium, Edge, Brave); PZ_AXI_BROWSER=<path> names one. It runs without a window and with an empty profile. Without one the HTML file is written and the command says so",
    ],
    examples: [`${BIN} post-read draw 59 --out ./post.html`, `${BIN} post-read draw @59 --class <id> --out ./post.html --pdf --png`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const { post, readState, extra: names } = await openPost(nid, postRef(parsed.positionals[0] as string), { markRead: flagBool(parsed, "mark-read"), alongside: (one) => people(nid, userIds(one)) });
    const nr = num(post.nr);
    const named = resolve(flagString(parsed, "out") ?? `post-${nr}.html`);
    const file = /\.html?$/i.test(named) ? named : `${named}.html`;
    // The renderers are loaded when a post is drawn: no other command waits for them.
    const { picturesIn, postHtml, textsOf } = await import("../../post-html.ts");
    const wanted = picturesIn(textsOf(post)).filter((address) => OWN.test(address) || (flagBool(parsed, "external-pictures") && /^https?:/i.test(address)));
    const pictures = await fetched(wanted);
    const facts = factsOf(nid);
    const { html, missing, math } = postHtml(post, { nid, postId: String(post.id), names, className: facts ? `${facts.number}: ${facts.name}` : `class ${nid}` }, pictures, new Date());
    const there = existsSync(file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, html);

    const beside = (ext: string): string => `${file.slice(0, -extname(file).length)}.${ext}`;
    const prints = { ...(flagBool(parsed, "pdf") ? { pdf: beside("pdf") } : {}), ...(flagBool(parsed, "png") ? { png: beside("png") } : {}) };
    const out: Output = {
      view: view(`drawing of post @${nr} in class ${nid}`),
      as_of: asOf(),
      read_state: readState,
      result: there ? "written (the file was there: replaced)" : "written",
      html: `${file} (${formatBytes(Buffer.byteLength(html))})`,
      holds: [pictures.size ? plural(pictures.size, "picture") : "no picture", math ? "typeset formulas" : "no formula"].join(", "),
      ...(missing.length ? { pictures_left_out: missing } : {}),
    };
    if (Object.keys(prints).length) {
      const browser = printer();
      if (browser) {
        await print(browser, html, prints);
        for (const [kind, path] of Object.entries(prints)) out[kind] = `${path} (${formatBytes(statSync(path).size)})`;
      } else {
        process.exitCode = 1;
        const none = process.env.PZ_AXI_BROWSER === undefined ? "this machine has no Chromium-family browser (Chrome, Chromium, Edge, Brave) that prints" : `PZ_AXI_BROWSER names no program that runs (${process.env.PZ_AXI_BROWSER})`;
        out.not_printed = `${Object.keys(prints).join(" and ")}: ${none}`;
      }
    }
    const external = missing.filter((address) => !OWN.test(address));
    const help = [
      ...(out.not_printed ? ["Open the HTML file and print it from the browser's menu, or set PZ_AXI_BROWSER=<path of the browser>"] : []),
      ...(external.length && !flagBool(parsed, "external-pictures") ? [`Run the same command with --external-pictures to fetch the ${plural(external.length, "picture")} from other sites`] : []),
    ];
    return { ...out, ...(help.length ? { help } : {}) };
  },
};
