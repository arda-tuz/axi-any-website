import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-groups group. */
export default defineGroupSkill({
  start: ["instr-groups list"],
  sections: [
    {
      heading: "Create Groups and Manage Class Groups: a class's groups (instructors)",
      body: [
        "`__BIN__ instr-groups` (`instr-groups list`) is Manage Class Groups of a class the account teaches: every group in the page's order with \"(N students, M instructors)\" and its id, and \"Allow students to join groups:\" Yes or No. `members <group>` lists who is in one group. A group is named by its id or its name. Two requests at the same time; nothing changes.",
        "`create <name>` (`--numbered <n>`: \"<name> 1\" to \"<name> n\"), `rename <group> <name>`, `delete <group>...` and `allow-join yes|no` each read the list and send the WHOLE list with only that change, then read it back (seen live: the class's only instructor, who made a group, was in it at once). Names follow the page's check (trimmed, 1 to 30 characters). `members-add <group> <address>... --as student|instructor` and `members-remove <group> <member>...` change one group (`me` names the signed-in account; the instructors' box makes a new address an instructor of the class). `csv <file>` is \"Create groups from a CSV file\" (`--mode create` resets every group); it always turns allow-join off, as the page does.",
        "On the teammate-search post: `teammates-close-all` closes every open request (only a request's author can open it again: the help line gives `class-extra teammate-status <request> open` for the account's own), `teammates-visibility public|private` sets who sees the post. `--dry-run` prints the exact request of every write.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Class groups of Manage Class: the class view, the page's rules (names, ids, the CSV reading) and the teammate post finder (groups.ts)", file: "`src/features/instr-groups/`" }],
  facts: [
    { fact: "The groups are `config.class_sections {section_list: [{id, name}], allow_enroll}` of the class's networks[] entry in window.USER of Manage Class; a member's groups are its `class_sections` in network.get_all_users", reliesOn: "class-manage" },
    { fact: "`network.set_class_sections {nid, class_sections: {section_list, allow_enroll}}` replaces the whole list (allow_enroll as the class has it, absent if it never had one); a new id is 11 random characters, \"_\", the class id; the answer is the roster", reliesOn: "instr-groups-save" },
    { fact: "`network.manage_users_to_sections {nid, section, add_emails, is_prof?}` or `{nid, section, remove_ids}` answers `{failed_to_add, added, users}`", reliesOn: "instr-groups-members" },
    { fact: "The teammate post's audience is the feed item's `feed_groups` (`instr_<nid>`: instructors only); `content.make_public` / `content.make_private {cid}` change it", reliesOn: "instr-groups-feed" },
  ],
});
