import type { DecodedBody } from "../core/core.ts";

/**
 * The site's reason when an answer with a 2xx status is a refusal: a JSON object with a filled `error` or
 * `errors` and nothing in `data` or `result`. Such a capture shows what an error looks like, not what the
 * operation answers, so it must not stand for it in a packet or a fixture.
 */
export function refusal(status: number | undefined, answer: DecodedBody | null | undefined): string | undefined {
  if (status === undefined || status < 200 || status > 299) return undefined;
  const v = answer?.kind === "json" ? answer.value : undefined;
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const filled = (x: unknown): boolean => (typeof x === "object" && x !== null ? Object.keys(x).length > 0 : Boolean(x));
  const error = filled(o.error) ? o.error : filled(o.errors) ? o.errors : undefined;
  if (error === undefined || filled(o.data) || filled(o.result)) return undefined;
  const first = Array.isArray(error) ? error[0] : error;
  const text = first && typeof first === "object" ? ((first as Record<string, unknown>).message ?? (first as Record<string, unknown>).code ?? JSON.stringify(first)) : first;
  return String(text).slice(0, 120);
}
