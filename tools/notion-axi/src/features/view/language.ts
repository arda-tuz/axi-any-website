import { dict, flagInt, flagList, flagString, usage, type Dict, type FlagSpec, type Parsed } from "axi-site-kit";
import { asJson, FILTER } from "../db/common.ts";
import { allOf, sorts, splitNames, where } from "../db/filter.ts";
import { property, same, type Property, type Source } from "../db/place.ts";

/**
 * The usual settings of a view as flags. What Notion's view language can say becomes that language (`configure` of the MCP tools); filters,
 * quick filters and order go to the official API, because `--where` knows relative dates, people and groups the view language does not.
 */
export const TYPES = ["table", "board", "list", "calendar", "timeline", "gallery", "form", "chart", "map", "dashboard"];

export const SETTINGS: FlagSpec[] = [
  { name: "where", type: "repeat", value: "<filter|none>", desc: 'Its filter, as `db query --where` takes it: "Status != Done and Due < today"' },
  { ...FILTER },
  { name: "quick", type: "repeat", value: "<property|filter|none>", desc: 'A quick filter above the rows: "Status", or with a value "Status = Done"' },
  { name: "sort", type: "repeat", value: "<property [desc]|none>", desc: "Its order: `Due desc, Name`" },
  { name: "group-by", type: "string", value: "<property>", desc: '"Status", "Status by group", "Status hide empty", or none' },
  { name: "sub-group-by", type: "string", value: "<property>", desc: "Second grouping of a board, or none" },
  { name: "show", type: "repeat", value: "<names>", desc: "The properties it shows, in this order" },
  { name: "hide", type: "repeat", value: "<names>", desc: "Properties it does not show" },
  { name: "date", type: "string", value: "<property [to property]>", desc: "The dates of a calendar or timeline: `Start to End`" },
  { name: "place", type: "string", value: "<property>", desc: "The place property of a map" },
  { name: "cover", type: "string", value: "<property>", desc: "The picture on the cards of a gallery or board" },
  { name: "card-size", type: "string", value: "small|medium|large", choices: ["small", "medium", "large"], desc: "Size of the cards of a gallery" },
  { name: "card-layout", type: "string", value: "default|compact", choices: ["default", "compact"], desc: "Cards of a board or gallery" },
  { name: "chart", type: "string", value: "column|bar|line|donut|number", choices: ["column", "bar", "line", "donut", "number"], desc: "Kind of a chart; --group-by is its x axis" },
  { name: "total", type: "string", value: "<what:property>", desc: "What a chart adds up: count, sum:Hours, average:Score" },
  { name: "stack-by", type: "string", value: "<property>", desc: "Parts of the columns of a chart" },
  { name: "wrap", type: "string", value: "yes|no", choices: ["yes", "no"], desc: "Break long cells into lines" },
  { name: "freeze", type: "int", value: "<n>", desc: "Columns of a table that stay when it scrolls sideways" },
  { name: "width", type: "repeat", value: "<name=pixels>", desc: "Width of a column of a table" },
  { name: "icon", type: "string", value: "<emoji|name_color|url|none>", desc: "The icon on its tab" },
  { name: "form", type: "string", value: "open|closed", choices: ["open", "closed"], desc: "Whether a form takes answers" },
  { name: "configure", type: "string", value: "<text>", desc: "More in Notion's own view language, as `notion-axi raw guide view-dsl-spec` describes it" },
];

const q = (name: string): string => `"${name.replace(/"/g, '\\"')}"`;

function grouping(text: string, source: Source, word: string): string {
  if (text === "none") return `CLEAR ${word}`;
  let rest = text.trim();
  const said: string[] = [];
  for (let found = true; found; ) {
    found = false;
    const tail = /[\s,]+(by (?:group|option)|(?:hide|show) empty)$/i.exec(rest);
    // A property may be called `Sorted by group`: its whole name comes first.
    if (tail && !source.properties.some((one) => same(one.name) === same(rest))) {
      said.unshift((tail[1] as string).toUpperCase());
      rest = rest.slice(0, tail.index);
      found = true;
    }
  }
  const ranked = [...said].sort((a, b) => Number(/EMPTY/.test(a)) - Number(/EMPTY/.test(b)));
  return [`${word} ${q(property(source, rest).name)}`, ...ranked].join(" ");
}

/** The first property of these types, for a view that cannot be without one. */
const first = (source: Source, types: string[], flag: string, kind: string): Property => types.map((type) => source.properties.find((one) => one.type === type)).find((one) => one !== undefined) ?? usage(`a ${kind} needs a property of the type ${types.join(" or ")}, and '${source.name}' has none`, [`Add one with \`notion-axi db property\`, then name it with --${flag}`]);

/** The view language for what the flags say. `made` is the type of a view that is being made: it gets what it cannot be without. */
export function configureOf(parsed: Parsed, source: Source, type: string, made = false): string {
  const out: string[] = [];
  const given = (name: string): string | undefined => flagString(parsed, name);
  const names = (name: string): string => flagList(parsed, name).flatMap((text) => splitNames(text, source)).map((one) => q(property(source, one).name)).join(", ");
  const raw = given("configure") ?? "";
  const lacks = (flag: string, word: RegExp): boolean => made && given(flag) === undefined && !word.test(raw);
  const group = given("group-by") ?? (lacks("group-by", /GROUP\s+BY/i) && (type === "board" || (type === "chart" && given("chart") !== "number")) ? first(source, ["status", "select", "multi_select", "people", "checkbox"], "group-by", type).name : undefined);
  if (group !== undefined) out.push(grouping(group, source, "GROUP BY"));
  if (given("sub-group-by") !== undefined) out.push(grouping(given("sub-group-by") as string, source, "SUB GROUP BY"));
  const date = given("date") ?? (lacks("date", /(CALENDAR|TIMELINE)\s+BY/i) && (type === "calendar" || type === "timeline") ? first(source, ["date", "created_time"], "date", type).name : undefined);
  if (date !== undefined) {
    const whole = source.properties.some((one) => same(one.name) === same(date));
    const [start = "", end] = whole ? [date] : date.split(/\s+to\s+/i);
    out.push(`${type === "timeline" ? "TIMELINE" : "CALENDAR"} BY ${q(property(source, start).name)}${end ? ` TO ${q(property(source, end).name)}` : ""}`);
  }
  const map = given("place") ?? (lacks("place", /MAP\s+BY/i) && type === "map" ? first(source, ["place"], "place", type).name : undefined);
  if (map !== undefined) out.push(`MAP BY ${q(property(source, map).name)}`);
  if (flagList(parsed, "show").length) out.push(`SHOW ${names("show")}`);
  if (flagList(parsed, "hide").length) out.push(`HIDE ${names("hide")}`);
  if (given("cover")) out.push(`COVER ${q(property(source, given("cover") as string).name)}`);
  if (given("card-size")) out.push(`CARD SIZE ${given("card-size")}`);
  if (given("card-layout")) out.push(`CARD LAYOUT ${given("card-layout")}`);
  const chart = given("chart") ?? (lacks("chart", /CHART\s/i) && type === "chart" ? "column" : undefined);
  const total = /^([a-z_-]+)(?:\s*(?::|\sof\s)\s*(.+))?$/i.exec(given("total") ?? "");
  if (given("total") !== undefined && !total) usage(`'${given("total")}' is not <what>:<property>`, ["--total count, --total sum:Hours, --total average:Score"]);
  if (chart !== undefined || total || given("stack-by")) {
    if (chart === undefined) usage("--total and --stack-by need the kind of the chart too", ["--chart column"]);
    out.push([`CHART ${chart}`, ...(total ? [`AGGREGATE ${(total[1] as string).toLowerCase().replace(/-/g, "_")}${total[2] ? ` ON ${q(property(source, total[2]).name)}` : ""}`] : []), ...(given("stack-by") ? [`STACK BY ${q(property(source, given("stack-by") as string).name)}`] : [])].join(" "));
  }
  if (given("wrap")) out.push(`WRAP ${type === "gallery" ? "PROPERTIES" : "CELLS"} ${given("wrap") === "yes"}`);
  if (flagInt(parsed, "freeze") !== undefined) out.push(`FREEZE COLUMNS ${flagInt(parsed, "freeze")}`);
  const widths = flagList(parsed, "width").map((text) => {
    const found = /^(.+)=\s*(\d+)$/.exec(text) ?? usage(`'${text}' is not <name>=<pixels>`);
    return `${q(property(source, (found[1] as string).trim()).name)} ${found[2]}`;
  });
  if (widths.length) out.push(`WIDTH ${widths.join(", ")}`);
  const icon = given("icon");
  if (icon !== undefined) out.push(icon === "none" || !icon ? "CLEAR ICON" : `ICON ${q(/^[a-z][\w-]*$/.test(icon) ? `icons/${/_[a-z]+$/.test(icon) ? icon : `${icon}_gray`}` : icon)}`);
  if (given("form")) out.push(`FORM ${given("form") === "open" ? "OPEN" : "CLOSE"}`);
  if (raw) out.push(raw);
  return out.join("; ");
}

/** What the official API is told: filter, quick filters and order. */
export async function restOf(parsed: Parsed, source: Source): Promise<Dict> {
  const body: Dict = {};
  const wheres = flagList(parsed, "where");
  const raw = flagString(parsed, "filter");
  if (wheres.length === 1 && wheres[0] === "none") body.filter = null;
  else if (wheres.length || raw) body.filter = allOf([...[await where(wheres, source)].filter((one) => one !== undefined), ...(raw ? [asJson(raw, "--filter")] : [])]);
  const order = flagList(parsed, "sort");
  if (order.length) body.sorts = order.length === 1 && order[0] === "none" ? null : sorts(order, source);
  const quick = flagList(parsed, "quick");
  if (quick.length === 1 && quick[0] === "none") body.quick_filters = null;
  else if (quick.length) {
    const all: Dict = {};
    for (const text of quick) {
      const plain = source.properties.find((one) => same(one.name) === same(text));
      if (plain) all[plain.id] = {};
      else {
        const { property: id, type: _, ...condition } = dict(await where([text], source));
        if (typeof id !== "string") usage(`'${text}' is more than one condition`, ["Give --quick once for each"]);
        else all[id] = condition;
      }
    }
    body.quick_filters = all;
  }
  return body;
}
