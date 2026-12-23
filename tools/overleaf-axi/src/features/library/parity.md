# library: The own library of references

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| library-list | Search and read the entries | `/library` | `overleaf-axi library list`, `overleaf-axi library view <key>` | covered | fixtures: lib-list; test: "the library is read to its last page, searched, and shown as BibTeX"; live: 2026-12-23 |
| library-add | Add entries, as BibTeX or a file | `/library`, Add | `overleaf-axi library add` | covered | fixtures: lib-add; test: "entries come from text or a file, change, go to the trash, come back and go for good"; live: 2026-12-23 |
| library-edit | Change an entry | `/library`, an entry, Edit | `overleaf-axi library edit <key>` | covered | fixtures: lib-edit; test: "entries come from text or a file, change, go to the trash, come back and go for good"; live: 2026-12-23 |
| library-trash | Delete entries, bring them back, delete them for good | `/library`, an entry, Delete; Trash, Restore | `overleaf-axi library delete <key>`, `overleaf-axi library restore <key>` | covered | fixtures: lib-delete, lib-restore; test: "entries come from text or a file, change, go to the trash, come back and go for good"; live: 2026-12-23 |
| library-file | Save entries as a .bib file | `/library`, Export | `overleaf-axi library download` | covered | fixtures: lib-file, library-file; test: "the library is saved as a .bib file, all of it or some entries"; live: 2026-12-23 |
