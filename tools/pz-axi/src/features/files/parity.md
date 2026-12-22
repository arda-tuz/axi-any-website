# files: parity rows

Every file of a class in one place. The page has no such list (it shows a file where it hangs), so the rows join what
the open posts, the Resources tab and the syllabus link show.

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| files-list | Every file of a class in one list: posts, answers, followups, replies, Resources, syllabus (read) | no page of its own: the open posts and the Resources tab | `pz-axi files list` | covered | fixtures: network.get_my_feed-drafts, network.filter_feed, content.get, course-page; test: "files list shows the files of posts, followups, Resources and the syllabus in one list, opens each post once, and loses no mark"; test: "files list of an inactive class sends no write, and leaves its unread post unread and unopened"; test: "files list --mark-read opens the posts left out too"; live: 2026-12-22 |
| files-view | Open one file of a class wherever it hangs: a post, an answer, a followup, Resources, the syllabus (read) | the open post or the Resources tab, a click on the file | `pz-axi files view` | covered | fixtures: content.get, course-page, post-read.redirect-s3, post-read.file-bytes, resources.file, resources.syllabus, resources.syllabus-file; test: "files view opens each row of the list: the path of the saved file, what it hangs on and its neighbours; a post's file opens without reading the post again"; live: 2026-12-22 |
| files-download | Download of all files of a class, nested as on the site, resumable (read) | the same | `pz-axi files download` | covered | fixtures: post-read.redirect-s3, post-read.file-bytes, resources.file, resources.file-head, resources.syllabus, resources.syllabus-file; test: "files download nests the files as the site does, finishes what was cut off, and a second run fetches nothing"; live: 2026-12-22 |
