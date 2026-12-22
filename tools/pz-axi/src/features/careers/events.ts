import { dict, dicts, list, listView, str, strings, view, type Command, type Dict, type Output } from "axi-site-kit";
import { BIN, htmlText } from "../../piazza.ts";
import { api } from "./api.ts";
import { careersTabs, DASHBOARD, notPublished, PUBLISH_HELP, readDashboard, type Dashboard } from "./network.ts";

/**
 * careers-events: Upcoming Events of the Piazza Employer Network (/careers/dashboard#/events, the
 * students_events_dashboard screen). The page asks `company_event.get_my_events_student {}` and draws each
 * event of a company it shows this account (`studentHelper.prepareEvent`): its list view keeps the events
 * that start after today, soonest first. An event is "new" when it was published after the account last
 * opened the screen (`profile_settings.last_saw_events`); the page then saves that it was opened
 * (`user_profile.set_last_saw_events`), which this command never sends, so its "new" marks stay.
 */

const pad = (n: number): string => String(n).padStart(2, "0");

/** The day of an event as the page keeps it: the UTC calendar day of its start, at local midnight. */
function dayOf(value: unknown): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const date = new Date(typeof value === "number" ? value : String(value));
  if (Number.isNaN(date.getTime())) return undefined;
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** "Attending: A, B and 3 more", as the list view writes it (the first two names). */
function attending(rsvps: Dict[]): string | undefined {
  if (!rsvps.length) return undefined;
  const names = rsvps.slice(0, 2).map((one) => str(one.name)).join(", ");
  return `Attending: ${names}${rsvps.length > 2 ? ` and ${rsvps.length - 2} more` : ""}`;
}

/** The page's RSVP link of an event of the second and third versions (the calendar's RSVP button). */
function rsvpLink(event: Dict, internalId: string): string | undefined {
  if (event.version === 3) return `https://piazza.com/checkin/${str(event.id)}`;
  if (event.event_version === "v2") {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str(event.start_date_str));
    const day = m ? `${pad(Number(m[1]))}${pad(Number(m[2]))}${m[3]}` : "";
    return `https://piazza.com/rsvp/${internalId}/${str(event.id)}/${day}`;
  }
  return undefined;
}

/** The events of the list view: prepared as the page does, future ones only, soonest first. */
export function upcoming(events: Dict[], dashboard: Dashboard, now: Date): Array<{ event: Dict; output: Output }> {
  const shown = new Map(dashboard.companies.map((company) => [str(company.internal_id), company]));
  const lastSaw = str(dict(dashboard.profile.profile_settings).last_saw_events);
  const lastSawAt = lastSaw ? new Date(lastSaw).getTime() : new Date(2013, 0, 1).getTime();
  const rows: Array<{ event: Dict; start: Date; output: Output }> = [];
  for (const event of events) {
    const config = dict(event.config);
    if (config.is_child) continue;
    const internalId = str(event.internal_id) || str(dashboard.byId.get(str(event.company_id))?.internal_id);
    const company = shown.get(internalId);
    if (!company && internalId !== "all") continue;
    const start = dayOf(event.start_date);
    if (!start || start.getTime() <= now.getTime()) continue;
    const startTime = str(event.start_time).trim();
    const endTime = str(event.end_time).trim();
    const description = str(event.description).trim() || str(dashboard.byId.get(str(event.company_id))?.short_about);
    const location = strings(event.schools)[0] ?? str(event.location);
    const isNew = event.published === true && Boolean(event.show_at) && new Date(String(event.show_at)).getTime() > lastSawAt;
    const rsvps = dicts(event.rsvp_list);
    const output: Output = {
      id: str(event.id),
      date: `${pad(start.getMonth() + 1)}/${pad(start.getDate())}/${start.getFullYear()}`,
      time: startTime ? `${startTime}${endTime ? ` - ${endTime}` : ""}` : "",
      title: str(event.title),
      company: company ? str(company.name) : "all companies",
      location,
      new: isNew ? "yes" : "no",
      rsvp: dashboard.following.includes(str(event.id)) ? "RSVP'd" : "not RSVP'd",
      rsvps: rsvps.length,
    };
    const names = attending(rsvps);
    if (names) output.attending = names;
    output.description = htmlText(description);
    const links = list(event.links).map(String).filter(Boolean);
    if (links.length) output.links = links.map((link) => (link.startsWith("http") ? link : `http://${link}`));
    const children = dicts(config.children).filter((child) => shown.has(str(child.internal_id)));
    if (config.is_parent && children.length) output.companies = children.map((child) => str(shown.get(str(child.internal_id))?.name)).join(", ");
    const link = rsvpLink(event, internalId);
    if (link) output.rsvp_link = link;
    rows.push({ event, start, output });
  }
  rows.sort((a, b) => a.start.getTime() - b.start.getTime());
  return rows.map(({ event, output }) => ({ event, output }));
}

export const events: Command = {
  spec: {
    path: "careers events",
    screen: "list",
    summary: "Upcoming Events of the Piazza Employer Network: the employer events after today, soonest first, each with its date and time, company, place, whether it is new, whether the account RSVP'd and who is attending",
    examples: [`${BIN} careers events`],
    notes: [
      "Two requests at the same time: the network's page (its companies, the account's profile) and company_event.get_my_events_student",
      "It changes nothing: the page saves that Upcoming Events was opened (which clears its \"new\" marks); this command does not",
    ],
  },
  run: async () => {
    const [dashboard, answer] = await Promise.all([readDashboard(), api.call("careers-events", { body: {} })]);
    const now = new Date();
    const rows = upcoming(dicts(answer), dashboard, now);
    const notice = notPublished(dashboard.profile, "events");
    const fresh = rows.filter((row) => row.output.new === "yes").length;
    const out = listView({
      name: "events",
      noun: "event",
      view: view("Upcoming Events of the Piazza Employer Network", "soonest first"),
      page: `${DASHBOARD}#/events`,
      tabs: careersTabs("Upcoming Events"),
      open: `nothing: the page shows an event whole, as it is here; \`${BIN} careers rsvp <id>\` RSVPs (the company sees the account), with --undo to take it back`,
      rows: rows.map((row) => row.output),
      total: rows.length,
      offset: 0,
      extra: { month: now.toLocaleString("en-US", { month: "long", year: "numeric" }), ...(notice ? { notice } : {}) },
      help: notice ? [PUBLISH_HELP] : [],
    });
    out.count = `${rows.length} upcoming event${rows.length === 1 ? "" : "s"}${fresh ? `, ${fresh} new` : ""}`;
    if (!rows.length) out.events = "none: the network has no upcoming event for this account";
    return out;
  },
};
