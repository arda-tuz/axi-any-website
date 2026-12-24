import { flagList, flagString, usage, type Dict, type Parsed } from "axi-site-kit";
import { userId } from "../../props.ts";
import { dayAfter, dayOf, localOf, machineZone } from "../calendar/times.ts";

/** The filter language of meeting notes, made of flags. */

const exact = (value: unknown): Dict => ({ type: "exact", value });
const only = (property: string, operator: string, value: unknown): Dict => ({ property, filter: { operator, value } });

/** `7d`, `2w`, `3m`: so long ago; else a day as `calendar` takes it. */
function day(text: string, flag: string): string {
  const [, count, unit] = /^(\d+)([dwmy])$/i.exec(text) ?? [];
  const zone = machineZone();
  if (!count) return dayOf(text, zone, flag);
  const days = Number(count) * ({ d: 1, w: 7, m: 30, y: 365 }[(unit as string).toLowerCase()] as number);
  return dayAfter(localOf(new Date(), zone).slice(0, 10), -days);
}

export async function filterOf(parsed: Parsed): Promise<Dict | undefined> {
  const given = flagString(parsed, "filter");
  const parts: Dict[] = [];
  if (given) {
    try {
      const said = JSON.parse(given) as Dict;
      // The site takes a group only, so one bare condition gets one around it.
      parts.push(Array.isArray(said.filters) ? said : { operator: "and", filters: [said] });
    } catch {
      usage("--filter is not JSON", ["`notion-axi raw guide query-meeting-notes-filter-schema` describes it"]);
    }
  }
  const words = parsed.positionals.join(" ").trim();
  // Each word on its own: "design review" finds "Review of the design" too.
  for (const word of words.split(/\s+/).filter(Boolean)) parts.push(only("title", "string_contains", exact(word)));
  const edited = flagString(parsed, "edited-since");
  const times: Array<[string, string, string | undefined, string]> = [
    ["created_time", "date_is_on_or_after", flagString(parsed, "since"), "--since"],
    ["created_time", "date_is_on_or_before", flagString(parsed, "until"), "--until"],
    ["last_edited_time", "date_is_on_or_after", edited, "--edited-since"],
  ];
  for (const [property, operator, text, flag] of times) if (text) parts.push(only(property, operator, exact({ type: "date", start_date: day(text, flag) })));
  for (const [property, flag] of [["attendees", "with"], ["created_by", "by"], ["last_edited_by", "edited-by"]] as const)
    for (const person of flagList(parsed, flag)) parts.push(only(property, "person_contains", [exact({ table: "notion_user", id: await userId(person) })]));
  if (!parts.length) return undefined;
  return parts.length === 1 && Array.isArray(parts[0]?.filters) ? parts[0] : { operator: "and", filters: parts };
}
