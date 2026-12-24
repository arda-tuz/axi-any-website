import { at, dict, isDict, str, usage, type Dict } from "axi-site-kit";
import type { Change, Table } from "../../records.ts";

/**
 * A setting by a name of its own, and where Notion keeps it. The page's switches are half "allow" and half "disable"; here `on` always
 * means that the thing named is allowed or happens.
 */
export interface Setting {
  name: string;
  says: string;
  group: string;
  table: Table;
  /** A column of the record, or `settings.<key>`. */
  at: string;
  /** `on`: true is on. `off`: the site keeps the opposite. A list or a map: the only values there are (map: our word to the site's). */
  takes: "text" | "names" | "on" | "off" | string[] | Record<string, unknown>;
  /** What holds while the record says nothing; a switch is then as its name in the record suggests. Printed with "(not set)", because the site does not say it. */
  unset?: string;
  /** Changed by an endpoint of its own instead of a transaction. */
  via?: "guests" | "patch";
  /** For text that has to look like something. */
  check?: (value: string) => string | undefined;
}

const words = (takes: Setting["takes"]): Array<[string, unknown]> | undefined => (Array.isArray(takes) ? takes.map((one) => [one, one]) : isDict(takes) ? Object.entries(takes) : takes === "on" ? [["on", true], ["off", false]] : takes === "off" ? [["on", false], ["off", true]] : undefined);

export const takesOf = (setting: Setting): string => words(setting.takes)?.map(([word]) => word).join("|") ?? (setting.takes === "names" ? "a,b,... or none" : "text");

export function show(setting: Setting, record: unknown): string {
  const held = at(record, setting.at);
  if (held === undefined || (held === null && !words(setting.takes)?.some(([, value]) => value === null))) {
    const usual = setting.unset ?? ({ on: "off", off: "on" } as Record<string, string>)[setting.takes as string];
    return usual ? `${usual} (not set)` : "-";
  }
  if (Array.isArray(held)) return held.map((one) => (isDict(one) ? str(one.url, str(one.name)) : String(one))).join(",") || "none";
  return words(setting.takes)?.find(([, value]) => value === held)?.[0] ?? (isDict(held) ? "connected" : String(held));
}

export function parse(setting: Setting, text: string): unknown {
  const given = words(setting.takes);
  if (given) {
    const hit = given.find(([word]) => word === text.trim().toLowerCase()) ?? given.find(([word]) => word === text.trim());
    return hit ? hit[1] : usage(`'${setting.name}' cannot be '${text}'`, [`It takes ${takesOf(setting)}`]);
  }
  const wrong = setting.check?.(text);
  if (wrong) usage(wrong);
  if (setting.takes === "names") return text === "none" ? [] : text.split(",").map((one) => one.trim()).filter(Boolean);
  return text;
}

/** `name=value ...`, or one `name value`. */
export function wanted(words: string[], all: Setting[], list: string): Array<{ setting: Setting; text: string }> {
  const pairs = words.length === 2 && !words.some((word) => word.includes("=")) ? [`${words[0]}=${words[1]}`] : words;
  return pairs.map((pair) => {
    const cut = pair.indexOf("=");
    if (cut < 1) usage(`'${pair}' names no value`, ["Write each setting as name=value"]);
    const name = pair.slice(0, cut);
    const setting = all.find((one) => one.name === name.toLowerCase());
    if (setting) return { setting, text: pair.slice(cut + 1) };
    const near = all.filter((one) => one.name.includes(name.toLowerCase()) || one.says.toLowerCase().includes(name.toLowerCase())).slice(0, 8);
    return usage(`there is no setting '${name}'`, [...near.map((one) => `${one.name}=${takesOf(one)}  ${one.says}`), `Run \`${list}\` for all of them`]);
  });
}

/** The changes of one transaction for settings that need no endpoint of their own: one for the columns of a record, one for its `settings`. */
export function changesOf(asked: Array<{ setting: Setting; text: string }>, idOf: (table: Table) => string): Change[] {
  const changes: Change[] = [];
  for (const { setting, text } of asked) {
    const inside = setting.at.startsWith("settings.");
    const command = inside && setting.table === "space" ? "shallowMerge" : "update";
    const path = inside ? ["settings"] : [];
    let change = changes.find((one) => one.table === setting.table && one.path?.length === path.length);
    if (!change) changes.push((change = { table: setting.table, id: idOf(setting.table), command, path, args: {} }));
    (change.args as Dict)[setting.at.replace("settings.", "")] = parse(setting, text);
  }
  return changes;
}

export const stateOf = (asked: Array<{ setting: Setting }>, records: Partial<Record<Table, unknown>>): Record<string, string> => Object.fromEntries(asked.map(({ setting }) => [setting.name, show(setting, dict(records[setting.table]))]));
/** The asked values in the words `show` prints. */
export const asWords = (asked: Array<{ setting: Setting; text: string }>): Record<string, string> => Object.fromEntries(asked.map(({ setting, text }) => { const value = parse(setting, text); return [setting.name, Array.isArray(value) ? value.join(",") || "none" : words(setting.takes)?.find(([, one]) => one === value)?.[0] ?? String(value)]; }));
export const rowsOf = (all: Setting[], records: Partial<Record<Table, unknown>>, about: string): Dict[] =>
  all.filter((one) => !about || `${one.name} ${one.says} ${one.group}`.toLowerCase().includes(about.toLowerCase())).map((one) => ({ setting: one.name, now: show(one, dict(records[one.table])), takes: takesOf(one), about: one.says, group: one.group }));
