# refs: The bibliography of a project

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| refs-list | Search and read the entries of all .bib files | The editor, References | `overleaf-axi refs list <project>`, `overleaf-axi refs view <project> <key>` | covered | fixtures: refs-list; test: "the bibliography is read to its last page, searched, and shown as BibTeX"; live: 2026-12-23 |
| refs-add | Add entries, as BibTeX or from the library | The editor, References, Add; Library, Add to project | `overleaf-axi refs add <project>` | covered | fixtures: refs-add, refs-new, lib-list; test: "entries are added as BibTeX or from the library; a key that is there already is named, not said to be added", "abbreviations of a .bib text are written out, and a preamble that goes nowhere is named"; live: 2026-12-23 |
| refs-edit | Change an entry | The editor, References, an entry, Edit | `overleaf-axi refs edit <project> <key>` | covered | fixtures: room-frame; test: "an edit changes the named fields alone and leaves the rest of the entry as its author wrote it"; live: 2026-12-23 |
| refs-delete | Delete entries | The editor, References, an entry, Delete | `overleaf-axi refs delete <project> <key>` | covered | fixtures: room-frame; test: "entries are deleted, and DOIs that are there already are told apart"; live: 2026-12-23 |
| refs-has | See whether the project has a DOI already | The editor, References, Add: "already in this project" | `overleaf-axi refs has <project> <doi>` | covered | fixtures: refs-dois; test: "entries are deleted, and DOIs that are there already are told apart"; live: 2026-12-23 |
