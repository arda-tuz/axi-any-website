import { dict, dicts, num, str, strings, type Dict } from "axi-site-kit";
import { tabLine } from "../../around.ts";
import { BIN } from "../../piazza.ts";
import { api } from "./api.ts";

/**
 * The Piazza Employer Network's page as its scripts read it (/careers/dashboard, the AngularJS app
 * "piazzaCareers"): its services `my_profile`, `all_companies` and `studentHelper` (datastore.js), done
 * here the same way. Every command of the group that shows the network reads this page once.
 */

export const DASHBOARD = "https://piazza.com/careers/dashboard";
export const PROFILE_CMD = `${BIN} careers profile`;
export const JOIN_CMD = `${BIN} account network join`;

export interface Dashboard {
  /** ALL_COMPANIES without the ones the page hides from this account (`visibleToMe`), by internal id, in the page's order. */
  companies: Dict[];
  /** Every company by its id (`co_...`): ALL_COMPANIES and ACTIVE_COMPANIES, as the events page looks them up. */
  byId: Map<string, Dict>;
  /** MY_PROFILE with the page's defaults (`my_profile`). */
  profile: Dict;
  /** The events the account RSVP'd (FOLLOWING). */
  following: string[];
  /** The visa choices of the profile (STUDENT_VISA_STATUSES): `{key, val, val_short}`. */
  visas: Dict[];
  /** The choices of Roles Interested In, by section (STUDENT_ROLES). */
  roles: Array<{ name: string; sub: string[] }>;
}

/** The page's `my_profile` service: MY_PROFILE with empty lists and maps where it has none, and the hidden companies as a set. */
function myProfile(raw: Dict): Dict {
  const profile: Dict = { ...raw };
  for (const key of ["applied", "following", "rsvpd"]) if (!Array.isArray(profile[key])) profile[key] = [];
  for (const key of ["company", "upcoming_work", "academics"]) if (!profile[key] || typeof profile[key] !== "object") profile[key] = {};
  const preference = dict(profile.preference);
  profile.preference = { ...preference, size: dict(preference.size), location: dict(preference.location) };
  profile.profile_settings = dict(profile.profile_settings);
  return profile;
}

/** `my_profile.visibleToMe`: a co-branded company (or one that holds schools) shows only to students of its schools, unless it is visible to all. */
function visibleToMe(company: Dict, schoolId: string): boolean {
  const cobranding = company.cobranding_info;
  if (cobranding === null || cobranding === undefined || typeof cobranding !== "object") return true;
  const c = dict(cobranding);
  if (c.is_cobranded && c.visible_all !== true) return !schoolId || strings(c.branded_schools).includes(schoolId);
  if (c.is_holder && c.visible_all !== true) return !schoolId || strings(c.held_schools).includes(schoolId);
  return true;
}

export async function readDashboard(): Promise<Dashboard> {
  const page = dict(await api.call("careers-dashboard"));
  const profile = myProfile(dict(page.profile));
  const schoolId = str(profile.school_id);
  const all = dict(page.companies);
  const companies = Object.entries(all)
    .map(([internalId, value]): Dict => ({ internal_id: internalId, ...dict(value) }))
    .filter((company) => visibleToMe(company, schoolId));
  const byId = new Map<string, Dict>();
  for (const company of companies) byId.set(str(company.id), company);
  for (const [internalId, value] of Object.entries(dict(page.active))) {
    const company: Dict = { internal_id: internalId, ...dict(value) };
    if (!byId.has(str(company.id))) byId.set(str(company.id), company);
  }
  return { companies, byId, profile, following: strings(page.following), visas: dicts(page.visas), roles: dicts(dict(page.roles).roles).map((one) => ({ name: str(one.name), sub: strings(one.sub) })) };
}

/** Whether the profile is published: the page's incognito bar says so on every screen while it is not. */
export const published = (profile: Dict): boolean => dict(profile.profile_settings).published === true;

/** The incognito bar of each screen, in its words; undefined once the profile is published. */
export function notPublished(profile: Dict, screen: "companies" | "events" | "profile" | "messages"): string | undefined {
  if (published(profile)) return undefined;
  const why =
    screen === "events"
      ? "To let companies see you're attending, publish your profile."
      : screen === "profile"
        ? "For your profile to be visible to others, publish your profile."
        : "To allow companies to discover and contact you, publish your profile.";
  return `Your profile is not published. ${why}`;
}

/** The dashboard's own menu, with the command of each screen. */
export const careersTabs = (here = ""): string =>
  tabLine(
    [
      { name: "Companies", command: `${BIN} careers companies` },
      { name: "My Profile", command: `${BIN} careers profile` },
      { name: "Network", command: `${BIN} careers network` },
      { name: "Messages", command: `${BIN} careers messages` },
      { name: "Upcoming Events", command: `${BIN} careers events` },
      { name: "Job Postings", command: `${BIN} careers jobs` },
    ],
    here,
  );

/** What the incognito bar's Publish Profile button does (accept the terms, opt in): the account group's join. */
export const PUBLISH_HELP = `Run \`${JOIN_CMD}\` to publish the profile through Account Settings' Piazza Network (the bar's Publish Profile accepts the same terms; employers can then find the account)`;

// ---------------------------------------------------------------------------------------------
// The filter values of the companies page and the profile's Company Preferences (datastore.js constants)

export const SIZE_RANGES = [
  { id: "1_100", name: "1-100", from: 1, to: 100 },
  { id: "100_500", name: "100-500", from: 100, to: 500 },
  { id: "500_1000", name: "500-1,000", from: 500, to: 1000 },
  { id: "1000_5000", name: "1,000-5,000", from: 1000, to: 5000 },
  { id: "5000_", name: "5,000+", from: 5000, to: null },
];

export const INDUSTRIES: Record<string, string> = {
  software_tech: "Software/Tech",
  biotech_healthcare: "Biotech/Healthcare",
  consulting: "Consulting",
  entertainment_media: "Entertainment/Media",
  finance: "Finance",
  hardware_engineering: "Hardware/Engineering",
  nonprofit: "Nonprofit",
  venture_capital: "Venture Capital",
};

/** locationMain, locationMetro and locationGlobal, by id. */
export const LOCATIONS: Record<string, string> = {
  sf: "SF Bay Area",
  ny: "New York City",
  atlanta: "Atlanta",
  austin: "Austin",
  boston: "Boston",
  chicago: "Chicago",
  dallas: "Dallas",
  la: "Los Angeles",
  philadelphia: "Philadelphia",
  seattle: "Seattle",
  dc: "Washington D.C.",
  midwest: "Midwest US",
  northeast: "Northeast US",
  south: "South US",
  west: "West US",
  australia: "Australia/NZ",
  asia: "Asia",
  canada: "Canada",
  china_asia: "China/East Asia",
  europe: "European Union",
  france: "France",
  germany: "Germany",
  india: "India",
  latin_america: "Latin America",
  middleEast: "Middle East",
  singapore: "Singapore",
  uk: "United Kingdom",
};

/** The places of the companies page's Location filter (locationMain, then locationMetro). */
export const FILTER_LOCATIONS = ["sf", "ny", "atlanta", "austin", "boston", "chicago", "dallas", "la", "philadelphia", "seattle", "dc", "midwest", "northeast", "south", "west"];

/** The keys of a preference map that are on (the page deletes a key it turns off; a false value counts as off). */
export const onKeys = (map: unknown): string[] => Object.entries(dict(map)).filter(([, on]) => Boolean(on)).map(([key]) => key);

// ---------------------------------------------------------------------------------------------
// The companies page (studentHelper.organizeCompanies, filterCompaniesByPreferences, companyScore)

/** `companySizeLocal`: the numbers of the company's size text and their average ("1001-5000" is 3000.5). */
function sizeAverage(company: Dict): number | undefined {
  const size = str(company.size);
  if (!size) return undefined;
  const digits = size.replace(/[^\d-,+]+/g, "").replace(/,/g, "").split(/[^\d]/).filter((part) => part !== "" && Number.isFinite(Number(part)));
  return digits.length ? digits.reduce((sum, part) => sum + Number(part), 0) / digits.length : 0;
}

/** `filterCompaniesByPreferences`: the companies that match the account's size, location and industry filters. */
export function matchesPreferences(company: Dict, profile: Dict): boolean {
  const prefs = dict(profile.preference);
  const cPrefs = dict(company.preference);
  const sizes = dict(prefs.size);
  if (Object.keys(sizes).length > 0) {
    const average = sizeAverage(company);
    if (average === undefined) return false;
    let match = false;
    for (const range of Object.values(sizes)) {
      const r = dict(range);
      if (average > num(r.from)) match = match || r.to === null || r.to === undefined || num(r.to) > average;
    }
    if (!match) return false;
  }
  const matchList = (mine: unknown, list: string, passIfSet: string | null): boolean => {
    const wanted = dict(mine);
    if (passIfSet && wanted[passIfSet]) return true;
    if (Object.keys(wanted).length === 0) return true;
    let pass = true;
    for (const [value, on] of Object.entries(wanted)) {
      if (!on) continue;
      pass = false;
      if (dict(cPrefs[list])[value]) return true;
    }
    return pass;
  };
  if (prefs.location && !matchList(prefs.location, "location", "any")) return false;
  if (prefs.industry && !matchList(prefs.industry, "industry", null)) return false;
  return true;
}

/** `companyScore` without its random part (0-99): what the account's filters add (industry 200, size 200, location 100, and 1,000 per match beside an industry match). */
export function preferenceScore(company: Dict, profile: Dict): number {
  const prefs = dict(profile.preference);
  const cPrefs = dict(company.preference);
  if (!profile.preference || !company.preference) return 0;
  let industry = 0;
  let size = 0;
  let location = 0;
  for (const key of onKeys(prefs.industry)) if (dict(cPrefs.industry)[key]) industry += 200;
  for (const key of onKeys(prefs.size)) if (dict(cPrefs.size)[key]) size += 200;
  for (const key of onKeys(prefs.location)) if (dict(cPrefs.location)[key]) location += 100;
  // Each score is added; size and location add 1,000 more when they match beside an industry match.
  let score = industry + size + location;
  if (industry > 0 && size > 0) score += 1000;
  if (industry > 0 && location > 0) score += 1000;
  return score;
}

/** The ids of the companies the account hid (`profile.hidden`). */
export const hiddenIds = (profile: Dict): Set<string> => new Set(strings(profile.hidden));

/** The page's company lists: the published ones (`show_profile`), split into shown and hidden. */
export function organize(dashboard: Dashboard): { shown: Dict[]; hidden: Dict[] } {
  const hidden = hiddenIds(dashboard.profile);
  const following = strings(dashboard.profile.following);
  const shown: Dict[] = [];
  const hiddenList: Dict[] = [];
  for (const company of dashboard.companies) {
    if (!company.show_profile) continue;
    const c = { ...company, following: following.includes(str(company.internal_id)), view_count: num(company.view_count), share_count: num(company.share_count) };
    (hidden.has(str(company.id)) ? hiddenList : shown).push(c);
  }
  return { shown, hidden: hiddenList };
}

/** The visa choice in the profile's words (`visaStatusesHash`; "us citizen" is shown as "I am a US citizen"). */
export function visaText(visa: unknown, visas: Dict[]): string {
  const key = str(visa);
  if (!key) return "Not set";
  if (key === "us citizen") return "I am a US citizen";
  return str(visas.find((one) => str(one.key) === key)?.val) || key;
}
