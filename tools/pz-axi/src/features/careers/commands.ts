import type { Group } from "axi-site-kit";
import { actionCommands } from "./actions.ts";
import { connect, network, student } from "./people.ts";
import { sectionCommands } from "./sections.ts";
import { companies } from "./companies.ts";
import { events } from "./events.ts";
import { menu } from "./menu.ts";
import { messages } from "./messages.ts";
import { profilePrivacy, profileRead, profileSet, profileUnblock } from "./profile.ts";

const group: Group = {
  name: "careers",
  summary: "The Piazza Employer Network (careers): the Employers menu of a class page, the network's companies, events, job postings and messages, what its screens let the account do, and the account's network profile",
  subcommands: {
    menu,
    companies,
    events,
    messages,
    profile: profileRead,
    "profile-set": profileSet,
    "profile-privacy": profilePrivacy,
    "profile-unblock": profileUnblock,
    ...sectionCommands,
    network,
    student,
    connect,
    ...actionCommands,
  },
  fallback: "menu",
};

export default group;
