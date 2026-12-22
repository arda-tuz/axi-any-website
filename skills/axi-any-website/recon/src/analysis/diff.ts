import type { BodyFile, IndexRecord } from "../ledger/model.ts";
import { credSlot, describeValue } from "./creds.ts";
import { preview, slotsOf, typeOf, type SlotValue } from "./slots.ts";

export interface DiffResult {
  constants: { slot: string; value: string }[];
  parameters: { slot: string; type: string; a: string; b: string }[];
  optional: { slot: string; in: string; value: string }[];
  credentials: { slot: string; kind: string; values: string }[];
  holdout?: { result: "pass" | "fail"; violations: { slot: string; problem: string }[] };
}

type Example = { rec: IndexRecord; slots: Map<string, SlotValue> };

/**
 * Two examples of one operation: a slot whose value is the same in both is a
 * constant, a slot that differs is a parameter, a slot only one has is
 * optional. A third example is the held-out check (api-anything's holdout,
 * see NOTICE): every constant must hold in it and it must bring no new slot.
 */
export function diffRequests(a: { rec: IndexRecord; body: BodyFile | null }, b: { rec: IndexRecord; body: BodyFile | null }, c?: { rec: IndexRecord; body: BodyFile | null }): DiffResult {
  const A: Example = { rec: a.rec, slots: slotsOf(a.rec, a.body) };
  const B: Example = { rec: b.rec, slots: slotsOf(b.rec, b.body) };
  A.slots.set("method", a.rec.method);
  B.slots.set("method", b.rec.method);
  A.slots.set("host", a.rec.host);
  B.slots.set("host", b.rec.host);
  const result: DiffResult = { constants: [], parameters: [], optional: [], credentials: [] };
  const names = [...new Set([...A.slots.keys(), ...B.slots.keys()])];
  const constantSlots = new Map<string, SlotValue>();
  for (const slot of names) {
    const inA = A.slots.has(slot);
    const inB = B.slots.has(slot);
    const va = A.slots.get(slot) as SlotValue;
    const vb = B.slots.get(slot) as SlotValue;
    if (inA !== inB) {
      result.optional.push({ slot, in: inA ? `only ${a.rec.n}` : `only ${b.rec.n}`, value: preview(inA ? va : vb) });
      continue;
    }
    // A credential is named apart from the parameters: it comes from the session, not from the command line.
    if (credSlot(slot, va) || credSlot(slot, vb)) {
      const same = va === vb;
      result.credentials.push({ slot, kind: describeValue(String(credSlot(slot, va) ? va : vb)), values: same ? "same value in both: a credential held for the session" : "differs: issued or computed per request" });
      if (same) constantSlots.set(slot, va);
      continue;
    }
    if (va === vb) {
      result.constants.push({ slot, value: preview(va, 80) });
      constantSlots.set(slot, va);
    } else {
      const ta = typeOf(va);
      const tb = typeOf(vb);
      result.parameters.push({ slot, type: ta === tb ? ta : `${ta}|${tb}`, a: preview(va), b: preview(vb) });
    }
  }
  if (c) {
    const C = slotsOf(c.rec, c.body);
    C.set("method", c.rec.method);
    C.set("host", c.rec.host);
    const violations: { slot: string; problem: string }[] = [];
    const known = new Set(names);
    for (const [slot, value] of constantSlots) {
      if (!C.has(slot)) {
        violations.push({ slot, problem: `constant in ${a.rec.n} and ${b.rec.n}, absent in ${c.rec.n}: optional after all` });
        continue;
      }
      const vc = C.get(slot) as SlotValue;
      if (value !== vc) violations.push({ slot, problem: `constant in ${a.rec.n} and ${b.rec.n} but ${credSlot(slot, vc) ? "a different credential" : preview(vc, 40)} in ${c.rec.n}: a parameter after all` });
    }
    for (const slot of C.keys()) if (!known.has(slot)) violations.push({ slot, problem: `new in ${c.rec.n}: neither ${a.rec.n} nor ${b.rec.n} has it` });
    result.holdout = { result: violations.length ? "fail" : "pass", violations };
  }
  return result;
}
