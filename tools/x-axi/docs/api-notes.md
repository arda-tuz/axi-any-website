# X: how its API works

What was learned about the site's own HTTP API while building this tool. Write a fact here the
moment it is confirmed, with the fixture that shows it; the maintain skill sends the next
maintainer to this file first. Never write a cookie, a token, a name or any other captured value.
`n=<number>` points into the local capture ledger (`.recon/x`, never shipped). State: 2026-12-22.

## Origins

| Origin | What it serves | Gets the session cookies |
|---|---|---|
| `https://x.com` | the page (new "x-web" client, Relay). The start page holds the client's public bearer key, `viewerScreenName`, `viewerId` and the pinned tabs in server-rendered data (n=132) | yes |
| `https://api.x.com` | every API call: `/graphql/...`, `/1.1/...`, `/2/...` | yes |
| `https://abs.twimg.com` | the client's script bundles (all operations are in them) | no |
| `https://pbs.twimg.com`, `https://video.twimg.com` | pictures; videos and GIFs (mp4 variants and m3u8) | no |
| `wss://chat-ws.x.com/ws` | Chat live updates, opened with a token from `GenerateXChatTokenMutation` (n=1479, 1481) | token |

## Session

- Cookies: `auth_token` and `ct0` are enough to name (`session.requiredCookies`); the import stores all of them.
- Tokens: `x-csrf-token` = the value of the cookie `ct0`; `authorization: Bearer <public web client key>`, the same for
  every visitor, read from the start page.
- Other headers the page sends: `x-twitter-auth-type: OAuth2Session`, `x-twitter-active-user: yes`,
  `x-twitter-client-language: en`, `timezone`, `origin`, `referer`, and `x-client-transaction-id` (next section).
- Signed out: the start page has no `viewerScreenName`; API errors 32 and 89.
- **`user-agent`**: Node sends `node` when a program names none, and X answers that with an empty 404 on every call (this was the
  cause of the 404 of `/1.1/account/multi/list.json` through the kit too). The tool sends its own name, `x-axi/<version>`; X accepts it.

## The page-computed header (`x-client-transaction-id`)

Page code computes it per request; it is an anti-automation measure. This tool does not compute or imitate it. Every
request is sent without it, and what the site then refuses is done in the browser.

| Sent without it over plain HTTP | Answer |
|---|---|
| every read tried (12 captured reads, then all of `gql.py`: home, bookmarks, post, notifications, folders, chat inbox) | 200 with data |
| BookmarkDelete, FavoriteTweet, likeButtonControlUnfavoriteMutation | 200, `"Done"`, read back |
| CreateRetweet | 404, empty body, nothing happened |
| deleteTweetMutation (own comment, own post) | 200, read back gone |
| CreateTweet (a comment, tried once) | **200 with an id, but without `result`, and no comment ever appeared**: a silent refusal. The page's own answer carries the whole post under `tweet_results.result` |
| `POST /1.1/friendships/create.json` and `destroy.json` | 200, worked and undone |
| `POST /1.1/blocks/create.json` | 200, the block stood in the page and in the list of blocked accounts |
| `POST /1.1/blocks/destroy.json` | **404 "that page does not exist"**, still blocked; the address is the one of the client code. Undone in the page |
| retweetButtonUnretweetMutation (undo repost), BookmarkAdd, the folder writes (create, rename, delete, put in, take out) | 200, read back |
| chat message | not possible: it is encrypted with a key that only the page has |

X can take one direction of a pair and refuse the other (repost, block). Never sent in either direction: mute, pin, highlight, hide a reply,
who can reply, mute a conversation, follow or pin a list, community join and leave. Their commands name the way back in the page.

So a refusal has two forms: a **404** (with an empty body, or "that page does not exist"), or a 200 whose new post cannot be read back. A command that
creates must read its result back before it says "done". An empty 404 has three causes: this one, no `user-agent` name of its own,
and probably an operation id that X no longer knows (`x-axi discover` tells).

The share links open the page's own composer with the text in it (`/intent/post?text=deneme` seen working, not sent). The
client code also takes `url`, `hashtags`, `via` and `in_reply_to=<post id>` there, and has `/intent/like`, `/intent/retweet`
(`tweet_id`) and `/intent/follow`; those were not tried.

## Request styles

- GraphQL `/graphql/<queryId>/<OperationName>` on `api.x.com`. Reads are GET with `?variables=<json>`; HomeTimeline and
  HomeLatestTimelineQuery are POST; writes are POST with JSON `{queryId, variables}`.
- No `features` object in the new client: switches travel as 14 variables
  `__relay_internal__pv__<name>relayprovider` (true or false, all in n=42). The Chat client still sends `features`.
- 18 switches were seen, 29 are named in the client. A query that lacks one it needs answers **422** with
  `errors[0].path = ["variable", "<name>"]`; more than it needs is accepted. So every call sends the switches
  the client code names for that operation (`variables` in `src/graphql.ts`), and a 422 names a missing one.
- Operation ids: every operation is a Relay artifact in the script bundles,
  ``params:{id:`<22 chars>`,metadata:{...},name:`<Name>`,operationKind:`query|mutation`,...}``. 883 names, one id each;
  crawl = the entry-client bundle and every chunk it names (1376 files, 57 MB, 12 to 26 s). `npm run ids` writes them with their
  switches into `src/operation-table.ts`; the switches of 191 of 192 captured requests are exactly those of the table.
- REST still in use: `/2/badge_count/badge_count.json`, `/1.1/dm/*` (old messages), `/1.1/friends/following/list.json`,
  `/1.1/account/settings.json` (GET), `/1.1/live_video_stream/status/<media key>` (livestreams).

### Operations captured (variables without the 14 switches)

| What | Operation | Variables |
|---|---|---|
| Pinned tabs | pinnedTimelinesQuery | none |
| For you / a topic tab | HomeTimeline (POST) | `tag: null` / `tag: "<id>"`, `count`, `cursor`, `requestContext: "launch"`, `seenTweetIds` |
| Refresh a tab | HomeTimeline (POST) | `cursor` = the **top** cursor of the last answer, `count: 40`, `deviceStatus`, `requestContext: null` (n=243) |
| Following | HomeLatestTimelineQuery (POST) | `count, cursor, enableRanking, requestContext, seenTweetIds` |
| All bookmarks | BookmarkTimeline | `count: 20, cursor` |
| Folders | HistoryFoldersQuery | none; `...bookmark_collections_slice.items[] {id, name}` |
| Posts of a folder | bookmarkCollectionQuery | `bookmarkCollectionId, count, cursor` |
| Search bookmarks | bookmarkSearchQuery | `rawQuery, count, cursor` |
| Own likes | likesQuery (n=674) | see ledger; answer path `favorites_by_time_timeline_v2` |
| Bookmark add, remove | BookmarkAdd, BookmarkDelete | `tweetId` |
| Folder create, rename, delete | bookmarksCreateFolderModalMutation, bookmarksFolderModalsEditMutation (n=1654), bookmarksFolderModalsDeleteMutation (n=1660) | `{name}`; `{bookmarkCollectionId, name}`; `{bookmarkCollectionId}` |
| Post into, out of a folder | bookmarksAddToFolderPutMutation, shareButtonRemoveFromFolderMutation (n=1647) | `folderId, tweetId` |
| Delete a post or comment | deleteTweetMutation | `tweetId` |
| One post | TweetResultByRestId | `restId, withFocalTweet: true` |
| Post with replies | TweetDetail | `focalTweetId, cursor, rankingMode: null, "Recency" or "Likes"`, `withFocalTweet: true`, `referrer`, `ruxContext`, `withRuxInjections` |
| Who reposted | tweetRetweetersQuery | `tweetId, count, cursor, enableRanking` |
| Quotes of a post, search | SearchByRawQuery | `rawQuery` (`quoted_tweet_id:<id> OR ...`), `product: Top, Latest, People, Media`, `querySource`, `count`, `cursor` |
| Article | ArticleByTweetId | `restId` (the post's id) |
| Profile | UserByScreenName | `screenName, withIdentity`; id to name: userIdRedirectQuery |
| Profile lists | UserOriginalsTimeline (`sortByMostLiked`), UserRepliesTimeline, UserRepostsTimeline, UserPhotoTimeline, UserVideoTimeline, UserArticlesTweets, UserHighlightsTweets | `screenName, count, cursor` |
| About an account | AboutAccountQuery | `screenName` |
| Like, unlike | FavoriteTweet, likeButtonControlUnfavoriteMutation | `tweetId, engagementRequest: null` |
| Repost, undo | CreateRetweet (`+ engagementRequest`), retweetButtonUnretweetMutation | `tweetId` |
| Post | CreateTweet (n=1539) | `tweet_text, media, reply, attachment_url, card_uri, conversation_control, ...` (all others null) |
| Notifications | NotificationsTimeline | `timelineType: All, Mentions or Priority`, `count`, `cursor` |
| Mark notifications seen | useReportNotificationsSeenMutation | `cursor` (the top one), `timelineType` |
| Chat inbox | GetInitialXChatPageQuery | `max_local_sequence_id: null` for everything, `query_settings`, `message_pull_version`, plus `features` |

### Follow

`POST /1.1/friendships/create.json` / `destroy.json`, form body `user_id=<id>`. The answer describes the state **before**
the call (`following` is the old value). Read the state back with UserByScreenName and `withIdentity: true`
(`relationship_perspectives {following, followed_by, muting, blocking, blocked_by}`); with `false` those keys are
missing. Limits: create 15 per 15 minutes, destroy 187. The page asks before it unfollows.

## The error envelope

`{"errors":[{"code","message",...}]}`, also with status 200. A write that worked says `"Done"` or returns the new object.
A request the site refuses as not coming from its page: 404, empty body.

## Lists

- Every list is a "timeline": `...instructions[]` with `TimelineAddEntries.entries[]`. Entry ids: `tweet-<id>`,
  `promoted-tweet-...` (advertising), `conversationthread-<id>` (a reply with its nested replies in
  `content.items[]`), `notification-...`, `cursor-top-...`, `cursor-bottom-...`, `cursor-showmorethreads-...`,
  `label-...`. Other instructions: TimelineClearCache, TimelineShowAlert, TimelineMarkEntriesUnreadGreaterThanSortIndex.
- Paging: send the value of the bottom cursor as `cursor`, `count: 20`. There is no total. A list that ended still gives
  a bottom cursor: the end is a page without posts.
- Replies: page 1, then cursor `Bottom`; the last cursor is `ShowMoreThreads` ("Show probable spam", n=862).
- **The search changes the form of its cursors.** On page 1 they stand among `TimelineAddEntries.entries`; from page 2 on each comes in an
  instruction of its own, `TimelineReplaceEntry {entry_id_to_replace, entry}`, with one `entry`. Seen on three pages of Latest and Media, also in
  the quotes of a post and in `from:<name> until_time:`. Who reads `entries` only sees page 2 without a cursor and takes it for the end.
- A page with rows, without a cursor and without the end mark is no proof of an end: `Timeline.open` in `src/timeline.ts`.
- A grid (Photos) and nested replies go on with `TimelineAddToModule {module_entry_id, module_items}` instead of new entries.
- `TimelineTerminateTimeline {direction: Bottom}` is X's own end mark; not every list sends it, so a page that brings nothing
  new is the end too. `Top` says nothing about the end.
- Lists can be sparse: some videos come without `video_info` (no file, no length) and some posts without `url_entities` (the
  `t.co` link stays). TweetResultByRestId of the same post has them (3 of 3 tried).
- Home: For you brings other posts on every read (0 of 31 the same; no cursor needed). Following without ranking is strictly
  newest first by the last post of each entry; the page itself asks for `enableRanking: true`. Following mixes `tweet-` entries
  with `home-conversation-` entries (a post and the new reply below it): 23 of 83 entries in one page.
- X does not keep to `count`: 20 asked gave 31 (For you) and 60 to 110 posts (Following).
- HomeLatestTimelineQuery (Following) sometimes answers a first page with its two cursors and no post, without an error: 1 of 5 requests sent side by
  side, 0 of 9 sent one after the other (2026-12-23). The tool asks once more.
- Bookmarks in a folder page the same way (cursor values look like `-1797700050462`).

### Cursors and pages (2026-12-22, after the review)
- X checks no cursor: an unknown one gives the top of `UserOriginalsTimeline` and `HomeTimeline`, and "Dependency: Unspecified" in others.
- `HomeTimeline` ignores `count`, and the page behind one and the same cursor is made anew on each request. Rows that a limit cut off can
  only be printed later from a copy of the page (the kit's `walkPages` keeps it for a day).
- The second page of `NotificationsTimeline` carries the unread line too.
- Lists of people (followers, following, members and followers of a list) carry `TimelineTerminateTimeline` `Bottom` on EVERY page, also
  when many more follow. Their cursor tells the end: it has the form `<place>|<time>`, and the place is `0` below the last row
  (`src/timeline.ts`). They ignore `count` as well: 20 asked, 70 and then 50 came.

### Texts that X cuts
- `nested_quoted_tweet_results` (a post inside a quoted post), `UserPhotoTimeline` and the posts of notifications hold a small form of a
  post: no `note_tweet`, `grok_annotations`, `cashtag_attachments`, `perspective`. A long text is cut at up to 280 of X's weighted
  characters, at the end of a word, and nothing in the answer says so.
- `playPostsQuery {restIds, includesEngagement: true}` gives the full form of many posts in one GET (110 worked; 50 requests in 15
  minutes; 422 without `includesEngagement`), with `note_tweet.text` but without the targets of its links.
  `TweetResultByRestId` has the targets. `tweetSelectionUrtQuery` gives ids only.

### Posts behind "New post notifications"
- `tweetNotificationsQuery {count, cursor}`, the page `/notifications/device_follow`. `NotificationsTimeline` refuses the type `DeviceFollow`.
- The state of the bell of a profile is `legacy.notifications` in `UserByScreenName`.

### Who can be written to
- `GetUsersByScreenNameForXChat`, `chat_permissions`: `can_dm_on_xchat: false`, `can_dm_reason: "InboxClosed"` for accounts whose page draws
  the Message button. `legacy.can_dm` agrees with it.

## Pictures and videos: upload

`https://upload.x.com/i/media/upload.json` (n=1762 to 1765), without the page-computed header even from the page:
POST `command=INIT&media_category=tweet_image&media_type=image/png&total_bytes=<n>` (202, `media_id_string`), POST
`command=APPEND&media_id=<id>&segment_index=0` multipart, part `media` (204), POST `command=FINALIZE&media_id=<id>` (201).
Then `CreateTweet.media = {media_entities:[{media_id}], possibly_sensitive:false}`. A comment is CreateTweet with
`reply = {in_reply_to_tweet_id, exclude_reply_user_ids: []}` (n=1772). Uploaded media nobody uses expires after 24 h.

## Rate limits

Every answer carries `x-rate-limit-limit`, `-remaining`, `-reset` (epoch seconds); the window is 15 minutes, counted per
operation. Seen: HomeTimeline 500, HomeLatestTimelineQuery 187, NotificationsTimeline 1500, most small queries 50, badge
180 (REST) and 2000 (GraphQL), old messages 450, chat inbox 200, BookmarkDelete and FavoriteTweet 500, unlike 50.

## Read side effects

- Notifications: the API read (NotificationsTimeline) leaves the unread badge as it is (21 before, 21 after). The page
  clears it with a separate write, useReportNotificationsSeenMutation (21 before, 1 new one after).
- `/1.1/dm/inbox_initial_state.json` and GetInitialXChatPageQuery list conversations; they do not open one. The page marks
  a conversation read with its own event. No unread conversation was opened.

## The composer and other pages, seen while posting (2026-12-22)

- `https://x.com/compose/post?text=&quote_tweet_id=&in_reply_to=` opens the composer over Home with the text in it. The quoted or answered
  post is loaded a few seconds later. Home behind the window has its own composer: two buttons "Post", two file inputs; the window's is the last.
- After sending the window closes. The profile list has a new post after 2 to 10 seconds (a quote was missing after 5); by id it is there at once.
- The repost button is labelled "0 reposts. Repost", afterwards "1 repost. Reposted". Every own post has a paid button "Boost".
- A Chat conversation takes up to ten seconds to be drawn. With the own account it opened without the passcode, but an older encrypted
  message, which the command lists, was not shown. A sent message: "Sending", then "Seen". Own message: "...", "Delete for me", "Just me".

## Chat (direct messages)

- Chat is a program of its own: `https://chat.x.com/embed-v1.json` names its files, `dm-core-<hash>.js` (10 MB, on
  `abs.twimg.com/x-web/xchat/embed/assets/`) holds its 106 operations as pairs of id and name. `npm run ids` and `discover` read both.
  GetInboxPageRequestQuery and GetConversationPageQuery look like the next pages of inbox and conversation; never sent by this tool.
- Two stores. Old, unencrypted conversations: `/1.1/dm/inbox_initial_state.json` gives plain text over HTTP (2 of them
  here). Everything since is Chat ("XChat"): GetInitialXChatPageQuery gives people, muted, archived, `has_more` and
  `latest_message_events[]`.
- An event is base64 of a binary Thrift struct: 1 sequence id, 2 uuid, 3 sender id,
  4 conversation id, 5 conversation token, 6 time in ms, 7 what happened (1 message: 100 contents, 101 key version;
  3 key change), 9 signature. **No field 101 means that the message is not encrypted** and 100 is readable.
- Encrypted contents need the owner's private key. It is kept behind the Chat passcode (Juicebox) and unlocked in the
  page only; the format is public (github.com/xdevplatform/chat-xdk, docs/CRYPTO.md). This tool does not ask for the
  passcode and does not take keys out of the browser. So over HTTP: who, when, how many, unread, and the text of
  unencrypted messages. The text of encrypted ones and a reply to them: only in the page.
- The page draws Chat in shadow roots (`main` looks empty to a normal query).

## Shape of a post (491 distinct posts merged)

`rest_id`; author `core.user_results.result.core {name, screen_name}`; text `details.full_text`, or
`note_tweet.note_tweet_results.result.text` for a long post (`full_text` is then cut); `details.created_at_ms`;
`counts {reply, retweet, quote, favorite, bookmark}_count`; `views.count` (string); `perspective {favorited, retweeted,
bookmarked}` (a key that is false can be absent); links `url_entities[] {url, expanded_url, display_url}` and
`note_tweet...entity_set.urls`; media `media_entities2[] {type: photo | video | animated_gif, media_url_https,
ext_alt_text, original_info, video_info.variants[] {bitrate, content_type, url}}`; `quoted_tweet_results`;
`legacy.retweeted_status_results`; `reply_to_results`, `reply_to_user_results`; `legacy.conversation_id_str`;
`card.legacy {name, binding_values[]}`; `article.article_results.result {title, preview_text}`; `edit_control`;
`birdwatch_pivot` (community note). `TweetWithVisibilityResults` wraps the post in `tweet`. A poll is `card.legacy` with `name: poll<2-4>choice_text_only` and `binding_values` `choice1_label`, `choice1_count` (a string),
`end_datetime_utc`, `counts_are_final`. The page makes one with `https://caps.x.com/v2/cards/create.json` and then `card_uri`.

## Search, people, lists, drafts, likes (2026-12-22, second round)

- Search takes X's search words in one text; `product` chooses Top, Latest, People, Media. `since:` and `until:` with a day are loose at the edges, so the
  tool sends exact seconds (`since_time:`, `until_time:`). X's language words are partly old: `iw`, `in`, `tl`, `zh`. `from:` an account that does
  not exist gives no error, just nothing. A page is 20 posts or people, 50 of Media.
- Lists of people (followers, following, members of a list): about 70 on the first page, then 50; X's end mark is on every page and means nothing,
  the place in the cursor does. X leaves out accounts without a word: 992 by its count, 985 listed.
- In a list of lists X leaves out the owner's id, and the number of members or followers when it is 0; an own list counts as followed; X's advice
  stands between the own lists. A list that is missing and a private one of somebody else answer alike: the id alone.
- An update of a list, of the tabs of Home, of a draft or a scheduled post replaces the whole object.
- Drafts and scheduled posts come in one answer each. The time of a scheduled post is in milliseconds there, in seconds in a request. Of a thread X
  gives the first text and only the type of the others. States that the page hides: Canceled, Completed, Dismissed, Draft.
- Likes: only the own ones, 20 per request, without the time of liking.
- Taken over HTTP without the page's header: follow, unfollow, bell, hide reposts, and everything about a private list (create, rename, add, take
  out, delete). **Refused: saving a draft**, with code 344 "You have reached your daily limit for sending Tweets and messages", although the account
  had hardly written that day. Most likely the same check that lets a post vanish silently; a real limit cannot be excluded. Sent once, not varied.

## Communities, Explore, the menu of a post, older messages (2026-12-22, third round)

- Every tab of Explore is a timeline of its own, read by its id with genericTimelineQuery; the ids come with the page of Explore. exploreTrendsQuery is the
  first tab again. Posts in a grid carry no time of their own on later pages: the id of the post holds it (`writtenAt` in `src/format.ts`).
- A community says what the owner may do there in `actions`; the role is `viewer_relationship.role`, `NonMember` for a stranger.
- The pinned post stands in the author of each own post (`pinned_items.tweet_ids_str`). Highlights are read with highlightItemQuery;
  `can_highlight_tweets: false` in the profile means no Premium.
- Older events of a Chat conversation: GetConversationPageQuery, tried live on one conversation that was read already. It answers events below a number, with
  `has_more` true until the empty page, and did not change the unread count. GetInboxPageRequestQuery (more conversations) was never needed here, so never sent.
- "Not interested": a page of For you holds `response_objects.feedback_actions`; the entry names its action by a key. The action `DontLike` has a
  `feedback_url`, which the page posts to as a form. None of 96 actions in one page had `encoded_feedback_request`, the other way of the client. Never sent.
- The time of a poll in the composer: the button says "Ends in 24h" and opens a calendar with a day and a time, set to one day from now. Its label
  counts in hours below two days ("Ends in 36h") and in days from then on ("Ends in 3d", "Ends in 2d 5h"; minutes only when there are no hours).
- Who can reply, in the composer: an icon (an open lock) at the right end of the row of small buttons, accessible name "Who can reply: Everyone". While a
  choice of a poll is empty the row is hidden.
- `affiliatesQuery` wants `teamName`; the page sends "NotAssigned" for everybody. 422 `cannot be null` without it. 20 people per page.
- A search `from:<name>` for an account that the owner blocks gives 0 posts and no error; probably because of the block (seen once).
- A poll in the composer: 2 to 4 choices of 1 to 25 characters, 5 minutes to 7 days, no pictures in the post, no quote, no schedule.

## Surprises

- After a like of an own post the page may open a "Boost" dialog (paid): close it, never accept.
- The Add to Folder dialog shows a folder made a moment ago only after a reload; the API lists it at once.
- Deleting a folder keeps its posts in "All Bookmarks".
- On 2026-12-22 05:20 the page refused `eval` through its content policy, so recon's capture could not be installed again.
  The capture of the night is complete enough; new captures need another way to load the recorder.

### X rebuilt its client (2026-12-23, x-axi 0.2.2)
- `entry-client-cf7aa8c4a2df7.js`: 160 of 883 operations have a new id (53 of the tool's), none is gone, one is new. The old ids still answered that day.
- 102 operations take one more client switch, `brandpartnertaggingenabled`; the page sends it as `false` (read from the addresses of its own requests).
  The other switches seen there have the values the tool sends. `spaceDockSessionQuery`, which the tool does not use, takes a second new one, `spotlightroom`;
  its value was not seen. `npm run ids` was the whole repair; the two POST fixtures of Home got the new key.
