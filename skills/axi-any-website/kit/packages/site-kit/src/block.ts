import type { ResponseView } from "./http.ts";
import { isDict } from "./json.ts";

/**
 * The page a site's check against automation (or its firewall) puts in place of an answer. It is no refusal of the account,
 * no sign of a lost session and no change of the site, although its status looks like one of them. The tool does not try to
 * get past it: it says so once, and the work goes on in the user's own browser.
 *
 * Only marks that such pages alone carry are listed, and in the form of the page's code, because a post or an article may
 * quote the words. Cloudflare's `challenge-platform` script is no mark: it stands in ordinary pages too.
 */
const HEADERS: Array<[string, RegExp]> = [
  ["cf-mitigated", /challenge/i],
  ["x-amzn-waf-action", /challenge|captcha/i],
  ["x-vercel-mitigated", /challenge|deny/i],
];
/** With an error status. Reddit's block page has its sentence at the end of 190 KB. */
const REFUSED = /<title>\s*Just a moment|>\s*You(?:'|&#39;|’)ve been blocked by network security|(?:src|href)=["']https?:\/\/[^"'/]*captcha-delivery\.com|id=["']px-captcha["']/i;
/** With status 403 alone: Akamai's other error pages carry the same address with another number. */
const DENIED = /<title>\s*Attention Required! \| Cloudflare|errors(?:\.|&#46;)edgesuite(?:\.|&#46;)net(?:\/|&#47;)18(?:\.|&#46;)/i;
/** With any status: the short pages of TikTok and Reddit that let a script work first. */
const WAITING = /class=["']_wafchallengeid["']|<input[^>]*name=["']js_challenge["']/;
export const WAITING_PAGE_CHARS = 30_000;

/** Hosts that serve nothing but such checks: a redirect to one of them is the check. */
export const isCheckHost = (host: string): boolean => /(^|\.)(captcha-delivery\.com|challenges\.cloudflare\.com)$/i.test(host);

export function isBlockPage({ status, headers, contentType, text, json, location }: Omit<ResponseView, "operation">): boolean {
  if (HEADERS.some(([name, value]) => value.test(headers[name] ?? ""))) return true;
  if (location && isCheckHost(location.hostname)) return true;
  if (json !== undefined) return status >= 400 && isDict(json) && (("blockScript" in json && "appId" in json) || (typeof json.url === "string" && URL.canParse(json.url) && isCheckHost(new URL(json.url).hostname)));
  if (!contentType.includes("html") && (contentType || !/^\s*</.test(text))) return false;
  if (status >= 400 && REFUSED.test(text)) return true;
  if (status === 403 && DENIED.test(text)) return true;
  return text.length < WAITING_PAGE_CHARS && WAITING.test(text);
}
