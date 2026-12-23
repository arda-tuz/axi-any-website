# Medium: how it answers

What was learned about the site while building this tool. Never write a cookie, a token, a name or any other captured value here.

## What a program gets, and what it does not

Sent plainly, once per kind, on 2026-12-23:

| Request | Answer to a program |
|---|---|
| `/feed/@<writer>`, `/feed/<publication>`, `/feed/<publication>/tagged/<topic>`, `/feed/tag/<topic>` | 200, RSS |
| `/feed` on a domain of a publication or writer | 200, RSS |
| `/robots.txt`, the sitemap | 200 |
| every page, `/p/<id>` too, also on a domain of a publication | 403, Cloudflare's check for browsers |
| `/_/graphql`, which every page reads and writes with | 403, the same check |
| `/oembed` | 403, the same check |

The check is technical, so the tool does not imitate a browser: all but the feeds goes through the browser the owner is signed
in to, as one printed call (`src/by-page.ts`). For that reason the tool holds no session, and no `auth` command exists.

## The feeds

- Ten newest stories at most, no paging, no parameter for more. A topic's feed has no fixed order of quality, only time.
- `content:encoded` is the whole story as HTML. A member story has `description` with a snippet instead, in a
  `medium-feed-item` block that ends in "Continue reading on Medium".
- `guid` is `https://medium.com/p/<id>`, `link` the full address with `?source=rss...`, `category` the topics, `dc:creator` the
  writer's name, `pubDate` and `atom:updated` the times.
- Two things in the HTML are not the story and are taken out: a pixel `/_/stat?event=...`, and the last line
  "... was originally published in ... on Medium".
- Not printed: `generator`, `webMaster`, `cloud`, `image`, `lastBuildDate` of the channel, because no page shows them.
- 404 with a page of HTML when nobody has the name.

## Addresses

- A story's link ends in `-<id>`, 8 to 12 hexadecimal digits. `/p/<id>` leads to it from anywhere, own domains included.
- A writer is `/@<name>` or `<name>.medium.com`; a publication `/<name>` or a domain of its own.
- `/me/lists`, `/me/lists/saved`, `/me/list/highlights`, `/me/lists/reading-history`, `/me/stories/responses`, `/me/list/queue`
  (the reading list), `/me/stories?tab=posts-scheduled&view=table|posts-published|posts-unlisted|submissions-outbox`,
  `/me/following-feed/all`, `/me/following-feed/topics/<topic>`, `/me/following`, `/me/following/suggestions`,
  `/me/settings/mute`, `/me/settings/<tab>`, `/me/stats`, `/me/audience`, `/me/notifications`, `/new-story`, `/p/import`.

## What the pages do (for the recipes)

- Lists load on scroll. In a browser pane that is not on screen nothing is drawn, so only a real scroll of the tool loads more.
- The wrapper of the buttons of a story (`header*Button`) is a `span` on some pages and a `div` on others.
- The clapping hands have no name and take only mouse down and up, not a click.
- The responses draw their list, throw it away about 0.4 s later and draw it again: a box opened in between is lost.
- The boxes for a response are Slate editors: they take a `beforeinput` event. Medium keeps an unsent text as a draft of its own.
- The story editor and the import box take a paste. The import box wants plain text in it.
- A hidden, empty `role=dialog` for the responses stands on every story and list page: "no dialog" never becomes true there.
- A story newly saved goes to the reading list first, whatever list is ticked afterwards. It stays there unless its box is unticked.
- After "Remove from reading history" the row stays until the page is loaded again.
- The button of a saved list is called "Remove from Your library", of a reposted story "Repost options".
- A scheduled story stands among the drafts too. The tab Scheduled shows a calendar unless the address says `view=table`.
- The story editor reads the selection when a key goes up, not when it changes: in a tab that is not in front a paste without one lands before
  the old text. The box of the import page shows its hint as text and ignores a paste while the selection holds only the letters of the hint.
- A second change of a draft while the first is still being kept ends in "You've edited this story elsewhere": the recipe stops with that text.
- 'Gift story', 'Member-only' and the numbers come seconds after the rows of a list, in several requests one after the other.
- The home page draws five stories by itself, other lists ten. `/me/following` shows five of each kind, the rest behind `See all (n)`.
- A private list has a lock without a name beside its number of stories (`viewBox='0 0 8 11'`), and nothing else that says so.
- The menu of the site has a link 'Following': the button of a page stands in `main` or, in a wide window, in `aside`.
- `medium.com/<publication>/about` is a page of the kind 404 when the publication has a domain of its own. The `link` of its feed names that domain.
- `medium.com/p/<id>` and `/@<name>` may lead to another host. The browser tool ends a batch there; the calls that are left work as a second one.
- The page for publishing has 'Notify your subscribers' ticked, also for a story that is scheduled.
- A new list loads the page of the list anew. A list that has a description shows its box at once, without 'Add a description'.
- The editor has no form for tables, lists inside lists and empty lines of code: `src/markup.ts` turns them into what it has and says so.
