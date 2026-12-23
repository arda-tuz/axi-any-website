# Substack: how its API works

What was learned about the site's own HTTP API while building this tool. Never write a cookie, a token, a name or any other
captured value here.

## Origins

| Origin | What it serves | Gets the session cookie |
|---|---|---|
| `https://substack.com` | the reader (feed, notes, chat, settings) and its API under `/api/v1/` | yes |
| `https://<name>.substack.com` | that publication: archive, comments, a post by name, its writers | yes |
| a publication's own domain | the same, public | no |
| `https://substackcdn.com` | program files and pictures | no |

## Session

- The cookie `substack.sid` alone makes a session. No other cookie, token or header is needed for what the tool sends.
- Signed out: 401 with `{"errors":[{"msg":"Please sign in"}]}`.
- `GET /user/profile/self` says who is signed in.

## Request styles

REST with JSON under `/api/v1/`. Some `DELETE`s carry a JSON body (likes, saves, restacks, a subscription), others none.
Several writes answer 200 with an empty body. The settings page carries its data in a script `preloads-json`.

## The error envelope

`{"error":"..."}` or `{"errors":[{location, param, value, msg}]}`. A 400 whose first error has `location: params` means that
the id in the address does not exist. 402: for paying readers. 403 with `{"error":""}` or a page of Cloudflare: see below.

## What a program may not do

Sent plainly, once per kind; each works from the page. The tool hands these to the browser and does not imitate the page.

| Request | Answer to a program |
|---|---|
| `POST /comment/feed` (publish a note, answer a note) | 403, a page of Cloudflare |
| every `POST` below `/messages/dm/` (send, edit, react, pin, mute, seen, accept) | 403, `{"error":""}` |
| `GET /user/<id>/subscriber-lists` (followers, following) | a check for a browser |

The `DELETE`s of messages, reactions, pins and mutes, the comments under posts (`POST /post/<id>/comment`) and drafts work.

## Lists

Most lists give `nextCursor` (opaque, some over 600 characters long), a few `more` with a `cursor`, search and leaderboards
count pages from 0. Substack takes page sizes up to 20 (posts) and gives no totals. The lists of who liked something name
fewer people than the number beside them (30 of 40 for a note, 43 of 64 for a post); the page shows no more either. The replies of a note come in branches
with some answers below each. The comments of a post come whole, as a tree.
A list of publications gives 20 at most (`sample_recommendation_count`; 25 is refused) and has no second part.

## Rate limits

About eight requests within three seconds, then 429 `Too Many Requests` without `retry-after`; open again within a second
or so. The kit waits and asks again up to four times, writes too, because a 429 was turned away unread. Two commands side
by side can use the four up.

## What marks something as read

Requests of their own, which this tool does not send when it reads: `POST /inbox/seen`, `/posts/<id>/seen`,
`/posts/<id>/progress`, `/reader/feed/<item>/seen`, `/chat/channels/<id>/seen`, `/messages/dm/<id>/seen`,
`/activity/seen`. No `GET` marks anything.

## Surprises

- A comment under a post and a note are one object; editing them is not: `/comment/<id>` and `/feed/comment/<id>`.
- A draft forgets which note it answers. A published note keeps the draft's id.
- The page's composer drops a poll when a picture or a link hangs on the same note.
- A free subscription without e-mails is in no list, as if it had ended.
- A reaction with a name that does not exist is kept without a word.
- The lists of who liked something carry no handle, only a number and a name.
- `GET /post/<id>/comments` takes any word as `sort` and answers an unknown one with the best first. The page sends
  `best_first`, `most_recent_first`, `oldest_first`.
- The restacks of a note are two lists: `/note/c-<id>/restacks` has those with words (their own notes, by pages),
  `/comment/<id>/restackers` everybody who restacked, the writers of the first list among them.
- `/recommendations/from/<publication>` leaves out what the account subscribes to. The list `0` of the publication
  (`/lists/<publication>/0`) has everything, 20 at most, and the true number in `item_count`.
- The inbox has two orders. `/inbox/top` is Priority, the page's first view and not by time; `/reader/posts` with
  `inboxType=inbox` is Recent.
- A text in the reader's own language has no translation: `{}` with 200 for a post, 422 with `{"error":""}` for a note.
- The words of a link are dropped in notes, drafts and comments: the address stands in their place. The answer to the
  request shows it already.
- A post can hold Share links with a token of the reader (`action=share`, `token=`).
- The first row of a profile is the latest post (`context.type` `latest_post`), whatever its date.
- A publication that moved answers 301 to its new host (`interconnects.ai`). One that left Substack takes its domain along:
  `latent.space` is another site that answers `/api/v1/archive` with numbers of its own and has no `x-served-by: Substack`.
- `/chat/<number of the publication>` leads (301) to `/chat/group/<channel>`. The page at the end holds the address too.
- `GET /lists/<publication>/<list>` takes the number of a list, not the short name in its address.

## Seen and not used

`/subscriptions/live` and `/live_streams` (empty for this account), `/search/history` (the page's own memory of searches),
`/handle/options`, `/realtime/token`, `/experiment_exposure`, `/reader/tentpole/marquee` (a banner), `/messages/suggestions`
(whom to write to: `people suggested` and `search people` serve that), `/reporting/flows` (see `docs/scope.md`).
