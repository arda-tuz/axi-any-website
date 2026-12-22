import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the careers group. */
export default defineGroupSkill({
  start: ["careers menu"],
  rules: [
    "Nothing of the network is sent to employers by a read: `careers companies`, `events`, `messages` and `profile` never mark a conversation read, never record that the account saw the events, and never count a view. A write (`careers profile-*`, `resume`, `picture`) changes the profile employers and students may see, and `careers connect`, `student-message`, `message-*`, `company-follow`, `company-upvote`, `rsvp` and `job-resume` reach companies or students: run them only when asked, and `--dry-run` them first.",
  ],
  sections: [
    {
      heading: "The Piazza Employer Network (careers): the Employers menu and its four screens",
      body: [
        "`__BIN__ careers` (`careers menu --class <id>`) is the Employers menu of a class page's top bar: whether the class shows it to this account (only to its students, never to its professors or TAs, never when the Piazza Network is turned off in Account Settings), the unread messages badge, and the four items with their links and the command for each screen. One request, two when the menu is shown.",
        "`careers companies` is the Piazza Employer Network's company cards (name, location, employees, views, followed), filtered and ordered by the account's company filters (size, location, industry) as the page does, without the page's random part of the order; `--hidden` lists the companies the account hid. `careers events` is Upcoming Events: the future events of the companies the page shows, soonest first, new ones marked, RSVP and attendees. `careers messages` is the Inbox (`--box outbox` for the Outbox), 20 conversations at a time with the page's cursor (`--after`), and `--show <key>` one conversation's messages. `careers profile` is Edit Employer Network Profile: every section the page draws. Each screen prints the page's \"Your profile is not published\" bar while the account has not published its network profile.",
        "`careers profile-set <visa|academics|coding-since|projects|links>` saves one section of the profile as its edit box does (academics and links whole, the other fields kept); `careers profile-privacy --students all|none --companies all|none` is the privacy box, which the page shows only to a published profile; `careers profile-unblock <company>` is Settings' Unblock. The other sections have their own command: `profile-preferences` (sizes, locations, industries, roles), `profile-badges`, `profile-headed-to`, `profile-worked-at add|edit|delete`, `profile-skills --set Python=expert`, `profile-status`, `profile-roles`, `resume upload|delete|show|hide`, `picture <file>`. Joining the network and publishing the profile is `account network join`.",
        "`careers network` is the profile's Network tab (other students, by tab or by a search such as `--skill Python --grad-year 2027`, `--all-piazza` beyond the account's own network), `careers student <id>` one profile (without an id the account's own, as a student or `--as-company` sees it), `careers connect <id>` the Connect button: the student gets the request. `careers student-message <id>` writes to a connected student.",
        "The screens' buttons: `careers company <name>` is a company's page (`company-upvote` upvotes an employee's story), `company-follow` and `company-hide` are its card's buttons, `careers rsvp <event>` RSVPs, `message-reply`, `message-read`, `message-spam` and `message-block` take a conversation's key; each has `--undo` where the page can take it back. `careers jobs` is Job Postings (Your Matches, or `--all`), `careers job-resume <job> <file>` submits a resume. Following, an RSVP and a reply need a published profile.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "The Employers menu (menu.ts), the network's page and its rules (network.ts: visibility, filters, the not-published bar), companies, events, messages, the profile with its writes (profile.ts, sections.ts), the Network tab (people.ts); what the page sends and what it never sends is in docs/api-notes.md", file: "`src/features/careers/`" }],
  facts: [
    { fact: "The class page draws the Employers menu only for a signed-in student of the class (`can_admin[nid]` 0) whose `config.email_prefs.careers.no_careers` is not set; its badge is `memo.get_unread_message_count {}`", reliesOn: "careers-account, careers-unread" },
    { fact: "GET /careers/dashboard carries the network in inline scripts: ALL_COMPANIES, ACTIVE_COMPANIES, MY_PROFILE, FOLLOWING (the event ids the account RSVP'd) and STUDENT_VISA_STATUSES", reliesOn: "careers-dashboard" },
    { fact: "Upcoming Events is `company_event.get_my_events_student {}` (an array); Messages is `memo.get_my_conversations_student {box_type, limit: 20[, updated_before]}` ({total, unread, conversations}); neither changes anything", reliesOn: "careers-events, careers-conversations" },
  ],
});
