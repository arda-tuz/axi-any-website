# YouTube: how its API works

What was learned about the site's own HTTP API while building this tool. Never write a cookie, a token, a name or any other
captured value here.

## Origins

| Origin | What it serves | Gets the session cookies |
|---|---|---|
| `https://www.youtube.com` | the page, its program, and the API under `/youtubei/v1/` | yes |
| `https://i.ytimg.com` | covers, and the small pictures above the time bar (`/sb/<video>/storyboard3_L<n>/`) | no |
| `https://suggestqueries-clients6.youtube.com` | what the search box offers | no |

Films come from `*.googlevideo.com` through yt-dlp, a program of its own that gets no cookie of the account.

## Session

- Cookies: `SAPISID`, `SID`, `HSID`, `SSID`, `APISID` and what stands beside them.
- `authorization: SAPISIDHASH <seconds>_<sha1("<seconds> <SAPISID> <origin>")>`: the page signs every request like this with
  the account's own cookie. `x-goog-authuser` is the number of the account in a browser with several, from the start page
  (`SESSION_INDEX`).
- Google exchanges the cookies in the browser every few minutes. A copy is refused after about 20 minutes. The kit then
  takes it again from the browser it came from, and checks that it is still the same account.
- Signed out: status 200 with a poorer answer. `responseContext.serviceTrackingParams[].params` then has `logged_in` = `0`.

## Request styles

One kind: `POST /youtubei/v1/<name>?prettyPrint=false`, JSON, with `context.client` (`WEB`, its version, `hl`, `gl`, the time zone, which cuts the days of the history). Reads are
POST too. The tool asks for English (`hl=en`) whatever the account's language, because counts and times are read from words.

| Name | What it does |
|---|---|
| `browse` | a screen by `browseId` and `params`, or its next part by `continuation` |
| `next` | what stands around a video; its comments by `continuation` |
| `player` | facts, subtitles, storyboard |
| `get_panel` | a window: `PAmodern_transcript_view`, `PAadd_to_playlist` |
| `search`, `navigation/resolve_url` | the search; what an address leads to |
| `like/*`, `subscription/*`, `comment/*`, `playlist/*`, `browse/edit_playlist`, `notification/*`, `feedback` | changes |

Screens: `FEwhat_to_watch`, `FEsubscriptions`, `FEhistory` (searched with `query`), `FEplaylist_aggregation`, `FEchannels`,
`VL<playlist>`, `VLWL`, `VLLL`, a channel's id. `FEtrending` is gone. A post is found with `resolve_url` of `/post/<id>`, which
gives `FEpost_detail` with `params`.

Many parameters are protobuf in base64 (`src/packed.ts`): the filters of the search, a place in a transcript, the comments of
a video by order or around one comment, a new comment. Those of the bell are taken from the page.

## The error envelope

`{"error": {"code", "message", "status"}}`: `NOT_FOUND`, `PERMISSION_DENIED`, `UNAUTHENTICATED`, `FAILED_PRECONDITION`. A comment that is not
taken answers 200 with `actionResult.status` and a text for the reader. A video that does not play answers 200 with
`playabilityStatus`. An unknown screen can answer 200 with an `alertRenderer`.

## Lists

A token of a `continuationItemRenderer`, and no totals but those the page prints. One thing is drawn in several forms
(`videoRenderer`, `lockupViewModel`, `playlistVideoRenderer`, `shortsLockupViewModel` ...): `src/items.ts` knows them. A list in
no known form is reported as a changed site. Below a short playlist stand suggestions in the form of its videos.

## Rate limits

The address of the subtitle files answered 429 ("automated queries") after a burst of parallel requests, and went on doing so.
The tool does not use it: the words come from the page's own window. Films are another matter: after several downloads
within a few hours yt-dlp got "Sign in to confirm you're not a bot" (2026-12-24). That question is for a person in a browser; the tool
says so and stops. Everything else took one request after the other without a limit. So: one by one, no bursts.

## What a change is answered with

- Like and unlike name the new state, a dislike only the kind of the action.
- A new comment comes back whole. A new reply is missing from the lists for up to about ten seconds.
- The history's buttons and the votes on comments show a change some seconds late.
- **The token of a change.** `responseContext.consistencyTokenJar.encryptedTokenJarContents` stands in the answer to every change. The page
  sends it with what it asks next, as `context.request.consistencyTokenJars`, for 600 seconds. Without it a read can meet a copy of
  the data that has not heard of the change: a playlist showed the old entries in 10 of 30 reads, even 5 s later, after it had shown
  the new ones already. With it: 0 of 30. The bell of a channel reads right at once, too (1 s instead of 5.5 s for a change). The
  lists of comments do not heed it.
- A removal from a playlist by video id is answered with success whatever stands there. Edits go through as a whole or not at all.
- `subscription/subscribe` without `params` switches the bell off, and the bell cannot be set on such a subscription any more.
- `runAttestationCommand` stands in the answer to a like, a dislike, a subscription, a new playlist, a video put into a
  playlist and a comment: YouTube asks the page for a proof that it is a browser. This tool neither makes nor sends one. Every
  change of the live tests stood there afterwards all the same. YouTube may weigh such a change less, or take a comment away
  later: that cannot be seen from here.

## What marks something as seen

Reading `notification/get_notification_menu` sets the number on the bell to 0. `get_unseen_count` does not. `player` and `next` enter
nothing into the history and count no view; the page does that with requests of its own while a film plays.

## Left out of the output

Advertisements (counted in `ads_left_out`), pictures of people, tracking values, the player's own settings, shelves such as
"Explore more topics".
