# saved: Saved posts

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| saved-read | Read the saved posts, all or of one folder, and search in them | `/saved/`, `/saved/folder/<id>/` | `threads-axi saved list`, `threads-axi saved search <words>` | covered | fixtures: saved-all, saved-folder; test: "the saved posts, those of one folder, and the ones with certain words"; live: 2026-12-23 |
| saved-folders | See the folders | `/saved/`, the folders | `threads-axi saved folders` | covered | fixtures: saved-folders; test: "the saved posts, those of one folder, and the ones with certain words"; live: 2026-12-23 |
| saved-save | Save a post and take it out | a post, More, Save | `threads-axi saved add <post>`, `threads-axi saved remove <post>` | covered | fixtures: saved-add, saved-remove, saved-file, saved-unfile; test: "save, file, move and take out"; live: 2026-12-23 |
| saved-move | Move a post to another folder | a saved post, More | `threads-axi saved move <post> --from <folder> --to <folder>` | covered | fixtures: saved-file, saved-unfile; test: "save, file, move and take out"; live: 2026-12-23 |
| saved-make | Make, rename and delete a folder | `/saved/`, New folder; a folder, More | `threads-axi saved create-folder <name> --post <post>`, `threads-axi saved edit-folder <folder> --name <name>`, `threads-axi saved delete-folder <folder>` | covered | fixtures: saved-create, saved-update, saved-delete; test: "a folder is made with a first post, renamed and deleted"; live: 2026-12-23 |
