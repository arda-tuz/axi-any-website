import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-folders group. */
export default defineGroupSkill({
  start: ["instr-folders show"],
  sections: [
    {
      heading: "Manage Folders: a class's folders and subfolders (instructors)",
      body: [
        "`__BIN__ instr-folders` (`instr-folders show`) is Manage Folders of a class the account teaches: the Folders switch, and every folder and subfolder in the page's order, each before its subfolders, with its level, its place among the folders beside it and its number of subfolders. A subfolder is written `parent/child`; the commands also take the site's `parent∕child` (U+2215). One request; it changes nothing.",
        "`add <name>` adds a folder after the last one (`--numbered --from 1 --to 4` makes `<name>1` to `<name>4`), `subfolder <folder> <name>` adds a subfolder (two levels at most), `move <folder> <position>` moves a folder among the folders beside it (its subfolders go with it), `delete <folder>...` deletes folders with their subfolders: each sends the WHOLE folder list as the class holds it at that moment with one change, then reads the class again and prints every folder whose place changed. `rename <folder> <new name>` renames a folder in place; its subfolders and the posts in it follow the new name. Names are cleaned as on the page (trimmed, every space made `_`, lower case; a `/` typed into `add` is part of a top-level name, not a subfolder); the page's alerts are refusals (an empty name, wrong numbers, a name a folder beside it has, deleting every top folder). `--dry-run` reads the class and prints the exact list that would be sent.",
        "`disable` turns folders off for the whole class (students then post without folders) and `enable` turns them on again; while they are off the page shows no folder editing and the folder commands refuse. Posts keep a deleted folder's name as a tag until they are edited.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Manage Folders: the folder tree as the page builds it (tree.ts), its saves; the page and the partial save are `src/manage-class.ts`", file: "`src/features/instr-folders/`" }],
  facts: [
    { fact: "A class's folders are one flat list of names in `folders` of its networks[] entry in window.USER of Manage Class; a subfolder is the entry `parent∕child` (U+2215), and a parent with no entry of its own comes first among the folders beside it", reliesOn: "class-manage" },
    { fact: "Adding, nesting, moving and deleting folders send `network.update {id, folders: <the whole list, each folder before its subfolders>}`; the Folders switch is `network.update {id, disable_folders: <bool>}`, read back as `config.disable_folders`", reliesOn: "class-update" },
    { fact: "`network.rename_folder {id, old_name, new_name}` (full names) renames the folder, its subfolder entries and the posts in it, and answers the folder list", reliesOn: "instr-folders-rename" },
  ],
});
