/**
 * Writes `shim.js`: the minified expression an agent passes to `javascript_tool`.
 * `--check` fails when the committed file is not what the sources produce.
 *
 * Run after `tsc`: the body is taken from the compiled modules, so that what is
 * minified is plain JavaScript whichever way this script itself was started.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { transform } from "esbuild";

const root = new URL("..", import.meta.url);
const { shimBody, wrapShim } = (await import(new URL("dist/src/shim/build.js", root).href)) as typeof import("../src/shim/build.ts");

const prefix = "var __recon_body=";
const min = await transform(prefix + shimBody(), { minify: true, target: "es2022", charset: "ascii", legalComments: "none" });
let body = min.code.trim();
if (!body.startsWith(prefix)) throw new Error("minifier changed the shape of the shim body");
body = body.slice(prefix.length).replace(/;$/, "");
// The minifier writes a line break inside a template literal as a real line break. The shim has to be one
// line (it is copied as one tool argument), and inside a template literal `\n` is the same character.
// Statements are never separated by line breaks in minified output, so every line break left is such a one;
// the parse below would fail otherwise.
body = body.replace(/\n/g, "\\n");
new Function(`return ${body}`);
const shim = `${wrapShim(body)}\n`;

const file = new URL("shim.js", root);
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(file, "utf8");
  } catch {
    // Reported below.
  }
  if (current !== shim) {
    process.stderr.write("shim.js is stale: run `npm run build`\n");
    process.exit(1);
  }
  process.stdout.write(`shim.js is current (${shim.length} chars)\n`);
} else {
  writeFileSync(file, shim);
  process.stdout.write(`wrote shim.js (${shim.length} chars)\n`);
}
