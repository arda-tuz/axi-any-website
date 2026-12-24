import { randomUUID } from "node:crypto";
import { dicts, list, str, usage, type Dict } from "axi-site-kit";
import { same, type Property } from "./place.ts";

const COLORS = new Set(["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"]);

/** `High=red`: a name with its color; a name may hold `=` as long as no color follows it. */
export function named(text: string): { name: string; color?: string } {
  const at = text.lastIndexOf("=");
  const color = at > 0 ? text.slice(at + 1).trim().toLowerCase() : "";
  return COLORS.has(color) ? { name: text.slice(0, at).trim(), color } : { name: text.trim() };
}
export const restOption = (text: string): Dict => {
  const { name, color } = named(text.replace(/^"(.*)"$/s, "$1"));
  return { name, ...(color ? { color } : {}) };
};

/**
 * `Status+=Waiting=yellow`, `Tags-=old, older`, `Tags=a, b=red`: the options of a property as the page's record will hold them. An option keeps
 * its id, so the rows that have it keep it too, also under a new name (`Tags: old -> new`). The official API cannot rename one.
 */
export function changedOptions(one: Property, record: Dict, how: "=" | "+=" | "-=" | "->", text: string, group?: string): { options: Dict[]; groups?: Dict[] } {
  if (!one.options) usage(`'${one.name}' is a ${one.type}: it has no options`);
  let options = dicts(record.options).map((entry) => ({ ...entry }) as Dict);
  let groups = record.groups === undefined ? undefined : dicts(record.groups).map((entry) => ({ ...entry, optionIds: [...list(entry.optionIds)] }) as Dict);
  const find = (name: string): Dict | undefined => options.find((entry) => str(entry.value) === name) ?? options.find((entry) => same(str(entry.value)) === same(name));
  const need = (name: string): Dict => find(name) ?? usage(`'${one.name}' has no option '${name}'`, [`Its options are: ${options.map((entry) => str(entry.value)).join(", ")}`]);
  const put = (name: string, color: string | undefined, into?: string): string => {
    let entry = find(name);
    if (!entry) options.push((entry = { id: randomUUID(), value: name, color: color ?? "default" }));
    else if (color) entry.color = color;
    const id = str(entry.id);
    if (groups) {
      const target = groups.find((entry_) => same(str(entry_.name)).replace(/\W/g, "") === same(into ?? "").replace(/\W/g, ""));
      const holds = groups.find((entry_) => list(entry_.optionIds).includes(id));
      if (into && !target) usage(`'${one.name}' has no group '${into}'`, [`Its groups are: ${groups.map((entry_) => str(entry_.name)).join(", ")}`]);
      const to = target ?? holds ?? (groups[0] as Dict);
      if (to !== holds) {
        if (holds) holds.optionIds = list(holds.optionIds).filter((entry_) => entry_ !== id);
        to.optionIds = [...list(to.optionIds), id];
      }
    }
    return id;
  };
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  if (how === "->") {
    const [old = "", fresh = ""] = text.split("->").map((part) => part.trim());
    const entry = need(old);
    const { name, color } = named(fresh);
    entry.value = name || usage(`the new name of '${old}' is missing`);
    if (color) entry.color = color;
  } else if (how === "-=") {
    const gone = new Set(parts.map((name) => need(name).id));
    options = options.filter((entry) => !gone.has(entry.id));
    groups = groups?.map((entry) => ({ ...entry, optionIds: list(entry.optionIds).filter((id) => !gone.has(id)) }));
  } else {
    const kept = parts.map((part) => {
      const { name, color } = named(part);
      return put(name, color, group);
    });
    if (how === "=") {
      options = kept.map((id) => options.find((entry) => entry.id === id) as Dict);
      groups = groups?.map((entry) => ({ ...entry, optionIds: list(entry.optionIds).filter((id) => kept.includes(str(id))) }));
    }
  }
  return { options, ...(groups ? { groups } : {}) };
}
