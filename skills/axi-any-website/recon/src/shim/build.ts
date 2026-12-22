import { reconCore } from "../core/core.ts";
import { VERSION } from "../version.ts";
import { installRecon } from "./page.ts";

/** Same FNV-1a as the shim's own self-check (and as the drain frames). */
export function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The body of the shim before minification: one function of the config, built from the two self-contained sources. */
export function shimBody(): string {
  return `function(c){return (${installRecon.toString()})((${reconCore.toString()})(),c)}`;
}

/**
 * Wrap a (possibly minified) body into the expression an agent evaluates.
 *
 * The wrapper checks the body against its checksum before running it: a pasted
 * shim is retyped by a model, and one changed character in ten thousand must
 * not run as a subtly different recorder. It then hands the body its own
 * source, which the shim keeps in the tab (window.name, sessionStorage) for
 * the one-line install after a reload. The leading comment is how that line
 * recognises the shim's text among whatever else a tab's name may hold.
 */
export function wrapShim(body: string): string {
  const check = fnv(body);
  return (
    `/*recon ${VERSION}*/(function R(h){var f=${body};var s=f.toString(),k=2166136261,i=0;for(;i<s.length;i++){k^=s.charCodeAt(i);k=Math.imul(k,16777619)}` +
    `k=(k>>>0).toString(16).padStart(8,"0");if(k!==h)return"recon shim: corrupted copy (checksum "+k+", expected "+h+"). Evaluate the output of \`recon shim --raw\` again, unchanged.";` +
    `return f({version:${JSON.stringify(VERSION)},line:${JSON.stringify(INSTALL_LINE)},source:"/*recon ${VERSION}*/("+R.toString()+")("+JSON.stringify(h)+")"})})("${check}")`
  );
}

/**
 * The line that installs the shim from the text a tab already holds: after `recon serve` seeded the tab, and
 * after every reload or navigation. It is evaluated by the browser tool itself, which a page's Content
 * Security Policy does not restrict; the eval is the synchronous part of that evaluation on purpose.
 * It holds no double quote and no backslash, so that it reads the same in TOON, in JSON and in a shell's single quotes.
 */
export const INSTALL_LINE =
  "(()=>{let s;try{s=sessionStorage.__recon_shim__}catch{}s=[name,s].find(t=>(t||'').startsWith('/*recon'));return s?(0,eval)(s):'recon: no shim in this tab. Run `recon serve`, navigate this tab to its seed URL, navigate back, evaluate this line again'})()";
