import { core } from "../core/instance.ts";
import type { BodyFile, IndexRecord } from "../ledger/model.ts";

export type SlotValue = string | number | boolean | null;

/**
 * Every place of a request that can hold a value, by a stable name:
 * `path[2]`, `query.page`, `header.x-app`, `body$.params.id`, `body.title`
 * (form field). A string that carries another encoding is opened: `$` starts
 * JSON, `&` starts a query string, so a parameter inside
 * `{"requests":[{"params":"query=x&page=2"}]}` is `body$.requests[0].params&page`.
 */
export function slotsOf(rec: IndexRecord, body: BodyFile | null): Map<string, SlotValue> {
  const out = new Map<string, SlotValue>();
  const put = (name: string, value: SlotValue): void => {
    if (out.size >= 3000) return;
    let key = name;
    for (let i = 2; out.has(key); i++) key = `${name}#${i}`;
    out.set(key, value);
  };
  const open = (name: string, value: unknown, depth: number): void => {
    if (value === null || typeof value === "number" || typeof value === "boolean") return put(name, value);
    if (typeof value === "string") {
      if (depth < 4) {
        const first = value.charAt(0);
        if (value.length > 1 && (first === "{" || first === "[")) {
          try {
            const parsed: unknown = JSON.parse(value);
            if (parsed !== null && typeof parsed === "object") return open(`${name}$`, parsed, depth + 1);
          } catch {
            // A plain string that starts with a brace.
          }
        }
        if (value.length < 4096 && core.looksEncodedForm(value)) {
          for (const [k, v] of core.parsePairs(value)) open(`${name}&${k}`, v, depth + 1);
          return;
        }
      }
      return put(name, value);
    }
    if (Array.isArray(value)) {
      if (value.length === 0) return put(name, "[]");
      value.forEach((item, i) => open(`${name}[${i}]`, item, depth));
      return;
    }
    if (value && typeof value === "object") {
      const keys = Object.keys(value);
      if (keys.length === 0) return put(name, "{}");
      for (const k of keys) open(`${name}.${k}`, (value as Record<string, unknown>)[k], depth);
    }
  };

  rec.path.split("/").forEach((seg, i) => {
    if (i === 0) return;
    let decoded = seg;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      // Keep the raw segment.
    }
    put(`path[${i}]`, decoded);
  });
  const q = rec.url.indexOf("?");
  if (q !== -1) {
    const end = rec.url.indexOf("#", q);
    for (const [k, v] of core.parsePairs(rec.url.slice(q + 1, end === -1 ? undefined : end))) open(`query.${k}`, v, 0);
  }
  for (const [k, v] of Object.entries(rec.headers)) put(`header.${k}`, v);
  const b = body?.request.body;
  if (b) {
    if (b.kind === "json" && b.value !== undefined) open("body$", b.value, 0);
    else if (b.kind === "form") for (const [k, v] of b.fields ?? []) open(`body.${k}`, v, 0);
    else if (b.kind === "multipart") {
      for (const p of b.parts ?? []) {
        if (p.file) put(`body.${p.name}`, `file(${p.file.type || "no type"}, ${p.file.size} bytes)`);
        else open(`body.${p.name}`, p.value ?? "", 0);
      }
    } else if (b.kind === "text" || (b.kind === "json" && b.text !== undefined)) put("body", b.text ?? "");
    else if (b.kind === "binary") put("body", `binary(${b.size ?? "?"} bytes)`);
  }
  return out;
}

export function preview(value: SlotValue, max = 60): string {
  const text = typeof value === "string" ? value : String(value);
  return text.length > max ? `${text.slice(0, max)}... (${text.length} chars)` : text;
}

export const typeOf = (value: SlotValue): string => (value === null ? "null" : typeof value);
