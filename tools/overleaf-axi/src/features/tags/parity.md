# tags: Tags

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| tag-list | See the tags | `/project`, the left side | `overleaf-axi tags list` | covered | fixtures: tags; test: "a tag is made, put on projects, taken off, changed and deleted; projects stay"; live: 2026-12-23 |
| tag-change | Make, rename, recolour and delete a tag | `/project`, New tag; a tag, More | `overleaf-axi tags create <tag>`, `overleaf-axi tags edit <tag>`, `overleaf-axi tags delete <tag>` | covered | fixtures: tag-new, tag-edit, tag-delete; test: "a tag is made, put on projects, taken off, changed and deleted; projects stay"; live: 2026-12-23 |
| tag-put | Put a tag on projects and take it off | `/project`, projects marked, Tags | `overleaf-axi tags add <tag> <project>`, `overleaf-axi tags remove <tag> <project>` | covered | fixtures: tag-put, tag-take; test: "a tag is made, put on projects, taken off, changed and deleted; projects stay"; live: 2026-12-23 |
