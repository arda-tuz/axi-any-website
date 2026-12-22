import { count, dict, flagBool, flagList, listView, num, str, usage, view, type Command, type Dict, type Output } from "axi-site-kit";
import { tabLine } from "../../around.ts";
import { BIN } from "../../piazza.ts";
import { careersTabs, DASHBOARD, FILTER_LOCATIONS, INDUSTRIES, LOCATIONS, matchesPreferences, notPublished, onKeys, organize, preferenceScore, PUBLISH_HELP, readDashboard, SIZE_RANGES } from "./network.ts";

/**
 * careers-companies: the Piazza Employer Network's companies (/careers/dashboard#/companies, the
 * students_company_dashboard_new screen). The page lists the published companies of ALL_COMPANIES
 * (`show_profile`) that it shows this account, keeps the ones the account hid under "Show hidden companies",
 * narrows both to the account's filters (employees, location, industry) and orders them by a score: the
 * filters' matches plus a random number of 0-99, after shuffling them. This command orders them by the
 * filters' matches alone and keeps the page's company list order among equals, so two runs agree.
 */

/** One company card: its name, office, employees, its views count, and whether the account follows it. */
function card(company: Dict): Output {
  return {
    id: str(company.internal_id),
    name: str(company.name),
    location: str(company.location),
    employees: company.size ? `${str(company.size)} Employees` : "",
    views: num(company.view_count),
    following: company.following ? "yes" : "no",
  };
}

/** The filters line ("Filters on: Employees: ..., Location: ..., Industry: ..."), only when one is set. */
function filtersOn(profile: Dict): Output | undefined {
  const prefs = dict(profile.preference);
  const sizes = SIZE_RANGES.filter((range) => dict(prefs.size)[range.id]).map((range) => range.name);
  // In the page's lists' order: the size ranges, locationMain then locationMetro (the line lists no other place), the industries.
  const locations = FILTER_LOCATIONS.filter((id) => onKeys(prefs.location).includes(id)).map((id) => LOCATIONS[id] ?? id);
  const industries = Object.keys(INDUSTRIES).filter((id) => onKeys(prefs.industry).includes(id)).map((id) => INDUSTRIES[id] ?? id);
  if (!Object.keys(dict(prefs.size)).length && !Object.keys(dict(prefs.location)).length && !Object.keys(dict(prefs.industry)).length) return undefined;
  return { employees: sizes.length ? sizes.join(", ") : "All", location: locations.length ? locations.join(", ") : "All", industry: industries.length ? industries.join(", ") : "All" };
}

/** The profile with the filters asked for in place of its own, as the page's filter panel sets them; without any, the profile as it is. */
function withFilters(profile: Dict, asked: { size: string[]; location: string[]; industry: string[] }): Dict {
  if (!asked.size.length && !asked.location.length && !asked.industry.length) return profile;
  const pick = (what: string, wanted: string[], choices: Array<{ id: string; name: string }>): string[] =>
    wanted.map((one) => {
      const key = one.trim().toLowerCase();
      return (choices.find((c) => c.id.toLowerCase() === key || c.name.toLowerCase() === key) ?? usage(`there is no ${what} filter "${one}"`, [`The choices: ${choices.map((c) => `${c.id} (${c.name})`).join(", ")}`])).id;
    });
  const on = (ids: string[]): Dict => Object.fromEntries(ids.map((id) => [id, true]));
  const sizes = pick("size", asked.size, SIZE_RANGES);
  return {
    ...profile,
    preference: {
      size: Object.fromEntries(SIZE_RANGES.filter((range) => sizes.includes(range.id)).map((range) => [range.id, range])),
      location: on(pick("location", asked.location, FILTER_LOCATIONS.map((id) => ({ id, name: LOCATIONS[id] ?? id })))),
      industry: on(pick("industry", asked.industry, Object.entries(INDUSTRIES).map(([id, name]) => ({ id, name })))),
    },
  };
}

export const companies: Command = {
  spec: {
    path: "careers companies",
    screen: "list",
    summary: "The companies of the Piazza Employer Network as its page shows them to this account: name, office, employees, views, whether the account follows each, with the account's filters; the companies it hid with --hidden",
    flags: [
      { name: "hidden", type: "boolean", desc: "The companies the account hid (the page's Show hidden companies)" },
      { name: "size", type: "repeat", value: "<employees>", desc: `The page's Employees filter: ${SIZE_RANGES.map((one) => one.id).join(", ")} (repeatable)` },
      { name: "location", type: "repeat", value: "<place>", desc: `The Location filter: ${FILTER_LOCATIONS.join(", ")} (repeatable)` },
      { name: "industry", type: "repeat", value: "<industry>", desc: `The Industry filter: ${Object.keys(INDUSTRIES).join(", ")} (repeatable)` },
    ],
    examples: [`${BIN} careers companies`, `${BIN} careers companies --industry finance --size 1000_5000`, `${BIN} careers companies --hidden`],
    notes: [
      "One request: the network's page, whose scripts carry the companies and the account's network profile",
      "The page orders companies by its filters' matches and breaks ties at random; this command keeps the page's company list order among equals",
      "--size, --location and --industry take the place of the account's filters for this list and save nothing, as on the page",
      "It changes nothing: the page counts a view of a company when its card is opened, and this command opens none",
    ],
  },
  run: async (parsed) => {
    const dashboard = await readDashboard();
    const { shown, hidden } = organize(dashboard);
    const profile = withFilters(dashboard.profile, { size: flagList(parsed, "size"), location: flagList(parsed, "location"), industry: flagList(parsed, "industry") });
    const sort = (list: Dict[]): Dict[] =>
      list
        .filter((company) => matchesPreferences(company, profile))
        .map((company, index) => ({ company, index, score: preferenceScore(company, profile) }))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map((one) => one.company);
    const filtered = sort(shown);
    const filteredHidden = sort(hidden);
    const wantHidden = flagBool(parsed, "hidden");
    const extra: Output = {};
    const notice = notPublished(profile, "companies");
    if (notice) extra.notice = notice;
    const filters = filtersOn(profile);
    if (filters) extra.filters_on = filters;
    const rows = (wantHidden ? filteredHidden : filtered).map(card);
    const all = wantHidden ? hidden.length : shown.length;
    extra.heading = wantHidden ? `Showing: ${filteredHidden.length} hidden companies` : filtered.length === shown.length ? "Showing all companies" : `Showing ${filtered.length} compan${filtered.length === 1 ? "y" : "ies"}`;
    const lists = [
      { name: "companies shown", command: `${BIN} careers companies` },
      { name: `Show hidden companies (${filteredHidden.length})`, command: `${BIN} careers companies --hidden` },
    ];
    const out = listView({
      name: "companies",
      noun: "company",
      view: view(wantHidden ? "Hidden companies of the Piazza Employer Network" : "Companies of the Piazza Employer Network", "by the account's filters, then the page's list order"),
      page: `${DASHBOARD}#/companies`,
      tabs: `${filteredHidden.length || wantHidden ? `${tabLine(lists, lists[wantHidden ? 1 : 0]?.name)}; ` : ""}${careersTabs("Companies")}`,
      open: `${BIN} careers company <id>`,
      rows,
      total: rows.length,
      offset: 0,
      extra,
      help: [...(rows.length ? [`Run \`${BIN} careers company-follow <id>\` or \`${BIN} careers company-hide <id>\` for a card's buttons (--undo takes it back)`] : []), ...(notice ? [PUBLISH_HELP] : [])],
    });
    if (rows.length) out.count = count(rows.length, rows.length, "company", "companies");
    else out.companies = wantHidden ? "none: the account has hidden no company of the network" : all ? "none: no company matches the account's filters" : "none: the network shows this account no company";
    return out;
  },
};
