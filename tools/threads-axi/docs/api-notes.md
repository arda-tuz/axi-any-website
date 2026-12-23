# Threads: how its API works

What was learned about the site's own HTTP API while building this tool. Never write a cookie, a token, a name or any other
captured value here.

## Origins

| Origin | What it serves | Gets the session cookies |
|---|---|---|
| `https://www.threads.com` | the page, GraphQL under `/api/graphql`, publishing under `/api/v1/media/`, uploads under `/rupload_*` | yes |
| `https://static.cdninstagram.com` | the program files, `/rsrc.php/...` | no |
| `https://*.cdninstagram.com`, `https://*.fbcdn.net` | pictures and videos; the addresses expire | no |

## Session

- Cookies: `sessionid`, `ds_user_id`, `csrftoken`.
- Header `x-csrftoken` = the cookie `csrftoken`. Header `x-ig-app-id`: one fixed number of the web page.
- Body token `fb_dtsg`, from the data of the start page (`DTSGInitialData`). It is kept until Threads takes it no more.
- Signed out, or a missing or old `fb_dtsg`: 200 with the HTML start page, for every request. An ended session: 302 to `/`.
- The start page names the signed-in account (`"viewer":{...}`).

## Request styles

- GraphQL: a form with `doc_id` (the number of a stored operation), `variables` as JSON text and `fb_api_req_friendly_name`.
  The page has about 660 of them. Some want switches among the variables (`__relay_internal__pv__Barcelona...relayprovider`).
  `src/operation-table.ts` is generated from the page's program, with number and switches. A few operations are named by no
  file that a page loads at its start (`LAZY` in `src/client-code.ts`): deleting a post, the options of a post, the order of the
  tabs of Home, the followed people's next part, a saved folder's next part.
- Publishing: a form to `configure_text_only_post/` (words, poll) or `configure_text_post_app_feed/` (one file), JSON to
  `configure_text_post_app_sidecar/` (2 to 20 files). Everything about the post stands in `text_post_app_info`, in the forms as JSON text.
- Uploads: the raw bytes, with name, size and measures in the headers.

## The error envelope

| What | Answer |
|---|---|
| Unknown `doc_id` | `errors[0].message`: `The GraphQL document with ID ... was not found.` |
| A refused write | `errors[0]` with `severity: CRITICAL` and a `description` |
| A part that failed | data, and an error of the severity `ERROR` beside it: no refusal |
| A missing switch or variable | `There was a problem with this request. Try again later.`, `missing_required_variable_value` |
| A repost or vote that is not allowed | `Error performing query.` |
| Hiding an own reply | `Cannot hush this post.` |
| A post that is gone, private or archived | `media: null`. An archived one stands in the archive only; its activity can still be asked, and it can be deleted |
| A time for a draft, set or taken away | often `Error performing query.`, although the change is made |
| The posts of somebody the account blocked | an error that calls itself a passing problem |

So an error of a write says nothing about the state. Every change is read back after an error (`lookAfter` in `src/change.ts`).

GraphQL answers come as `text/javascript`.

## Words

Texts of posts, bios and messages come as they were written: `&amp;` in an answer is what somebody typed, never an escape.

## Replies

An entry of the replies is one reply with some of those below it, in one flat list. `reply_level` says how deep each stands: it
answers the nearest one before it with a smaller level. Two neighbours of one level answer the same post. The author's own next
posts, an own reply to an own post among them, stand in `self_thread` and not among the replies. The number
`direct_reply_count` is higher than what the lists give to their end (331 counted, 194 given).

## Lists

`edges`, `page_info.end_cursor`, `has_next_page`. The page asks for 10 posts, 20 people, 25 saved posts. Totals exist only
where the page shows one, and Threads counts more than it names: likes, replies, followers of a big account. The panel of who
liked a post has no next part.

## People

By name and by number are two operations. After a block the name answers nobody, the number still answers. A person has a
second number for messages (`interop_messaging_user_fbid`). A post's code is its number in base 64 (`A-Za-z0-9-_`); a private
account's codes are longer, and the first eleven signs are the number.

## Rate limits

None was met: 574 requests went out within seven minutes, one command after the other.

## What marks something as seen

Requests of their own, which this tool does not send when it reads: the number of notifications, the read mark of a conversation.

## Surprises

- `useBarcelonaComposerEditPostMutation` answers `{"record": null}` with status 200 to a program and changes nothing. From the page
  the same act works. It is not imitated: `write edit` goes through the browser.
- The search ignores its filters, and for many words Top and Recent are the same posts.
- The search among the followers of a big account ignores the words and gives the first fifty.
- A topic has a writing for requests and one for the eye. `claudethreads` is shown as `Claude Threads`, and a request with the shown
  words means another topic with another number. The page itself sends the shown words when a feed is edited, and so changes
  such a topic. `topicWord` in `src/community.ts` finds the writing that leads back to the same number. In the list of joined
  communities the shown words are right.
- The feed itself says how many topics it has; the window "Edit feed" (`BarcelonaCustomFeedEditDialogQuery`) names them.
- "Post options" sends both of its choices each time. The answer to a new reply, and to a later post of a thread, says `everyone`
  whatever holds; read again, the post says it right.
- The search box shows people. Its request for words answers an empty list for most words.
- Threads takes any text as a reaction to a message only in part: a word ends in `Error performing query.`
- A feed with one topic, and that a community, goes under the community's name.
- Leaving a community sends the list of those that stay; changing a feed or a draft replaces the whole of it.
- `threads-axi api <operation>` takes the variables as `-p 'variables={...}'` and does not add the switches.

## Fields that are not printed

Tracking tokens, experiment switches, sizes of preview pictures, Instagram's own fields (music, usertags, location), and the
state of features left out.
