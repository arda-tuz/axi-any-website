import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-roster group. */
export default defineGroupSkill({
  start: ["instr-roster students"],
  sections: [
    {
      heading: "Enroll Students and Enroll Instructors: a class's rosters (instructors)",
      body: [
        "`__BIN__ instr-roster` (`instr-roster students`) is the Students Roster of a class the account teaches: \"N enrolled out of M (estimated)\", every student in the page's order (\"Last, First\", by name; `--sort first` keeps names as they are) with the address, whether the account is activated, and how many have not activated. `instr-roster instructors` is the Instructor Roster with each role. Two requests at the same time; nothing changes. `download --out <folder>` saves Download Roster as CSV under the site's file name and never overwrites a file.",
        "`estimate <n>` sets the estimated class size (the bar's Edit). Every other write reaches people at once and the page asks nothing first: `enroll <address>...` (or `enroll --file <path>`: the page parses any text for addresses) sends each new address Piazza's welcome email; `add-drop` asks the site which addresses of a full roster it would add and which students it would drop, and its help line is the `add-drop-confirm --add ... --drop ...` that does it; `remove` and `remove-instructor` un-enroll; `resend-activation` mails every student who has not activated; `enroll-instructors --professor <address> --ta <address>` enrols instructors (an address already in the class is sent with the other role, which the site was never seen doing). `--dry-run` reads the class and prints the exact request.",
        "With LMS roster sync on, the page has no enrolment form: the commands refuse.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Enroll Students and Enroll Instructors: the page's list order and address parsing (roster.ts), the partial network.update saves (a copy of instr-class's src/manage-class.ts)", file: "`src/features/instr-roster/`" }],
  facts: [
    { fact: "Members are `network.get_all_users {nid}`: role, `email` (\"a, b\" when the account has two), the name once activated, `class_sections`; entries with `us: true` are not listed", reliesOn: "class-members" },
    { fact: "Every roster change is `network.update {id, ...}` with only its keys (`enrollment`, `add_students` with `no_downgrade: true`, `remove_users`, `add_inst`, `add_ta`); the answer is the roster after it, never the class", reliesOn: "class-update" },
    { fact: "The Add/Drop check is `network.update {id, add_drop: true, no_downgrade: true, add_students}` and answers `[addresses to add, \"uid,email\" to drop]`; nothing changes until the confirm", reliesOn: "instr-roster-add-drop-check" },
    { fact: "`/download_roster/<nid>?order=lastname` is the roster CSV (`name,email,role,groups`), served as text/html with the file name in content-disposition", reliesOn: "instr-roster-csv" },
  ],
});
