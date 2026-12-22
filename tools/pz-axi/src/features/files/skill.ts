import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["files list", "files view", "files download"],
  sections: [
    {
      heading: "Every file of a class in one list",
      body: "`__BIN__ files list` names every file of a class wherever it hangs: posts, answers, followups, replies, Resources and the syllabus, each with its place and an `id`. `__BIN__ files view <id>` opens one of them as a click does: the file is saved into the tool's own folder and `file` is its path, to be read from there. `post-read view` prints the same ids for the files of a post (`@59:1`), and `resources` those of the Resources tab. `__BIN__ files download --out <folder>` saves them all, nested as the site nests them; run it again after a stop and it goes on where it was. The first run opens every post once, later ones only what changed. An unread post is opened only where its mark can be put back; the posts left out are named, and `--mark-read` opens them too (they are then read).",
    },
  ],
  files: [{ fact: "The list and the download of all files of a class", file: "`src/features/files/`, `src/class-posts.ts`, `src/course-files.ts`" }, { fact: "What opening one file or link does", file: "`src/open-file.ts`" }],
});
