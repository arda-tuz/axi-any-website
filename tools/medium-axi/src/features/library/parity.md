# library: Library

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| library-lists | The own lists, and the stories of a list | `/me/lists`; the page of a list | `medium-axi library lists`, `medium-axi library list <list>` | needs-browser | test: "the library opens its five tabs"; steps followed: 2026-12-23 |
| library-tabs | Saved lists, highlights, reading history, own responses | `/me/lists`, the tabs | `medium-axi library saved`, `medium-axi library highlights`, `medium-axi library history`, `medium-axi library responses` | needs-browser | test: "the library opens its five tabs"; steps followed: 2026-12-23 |
| library-edit | Make, change and delete a list | `/me/lists`, New list; a list, the three dots | `medium-axi library new-list --name <text>`, `medium-axi library edit-list <list>`, `medium-axi library delete-list <list>` | needs-browser | test: "a list is made, changed and deleted"; steps followed: 2026-12-23 |
| library-keep | Save a list of somebody else, and let it go | the page of a list, the bookmark | `medium-axi library save-list <list>`, `medium-axi library unsave-list <list>` | needs-browser | test: "a list is made, changed and deleted"; steps followed: 2026-12-23 |
| library-forget | Take one story out of the reading history | `/me/lists/reading-history` | `medium-axi library forget <story>` | needs-browser | test: "one story leaves the history, or all of them"; steps followed: 2026-12-23 |
| library-clear | Empty the reading history | `/me/lists/reading-history`, Clear history | `medium-axi library clear-history` | needs-browser | test: "one story leaves the history, or all of them"; steps not followed: it would delete the owner's real history for good |
