# Piazza: API notes (phase 1, from captures of 2026-12-21)

Ledger: `.recon/piazza/` (raw, local). Seq numbers below are ledger numbers.

## How a request is identified
- One JSON-RPC endpoint: `POST https://piazza.com/logic/api?method=<name>`, body
  `{"method": "<name>", "params": {...}}`, JSON. The method name travels in the query AND the body
  (`piazzaRpc()` in `src/api.ts` declares exactly that: `methodIn: "both"`, `paramsKey: "params"`,
  `unwrap: "result"`). Fixtures identify it by the body discriminator `method`.
- The client code also has `call_rb` to `/main/api` (older endpoint, same envelope) and plain
  `post(url, ...)`; the qa app's calls all go to `/logic/api` (bundle `packs/js/qa-<hash>.chunk.js`).
- 88 method names are in the qa bundle (`pz-axi discover` lists them; the regex is `RPC_NAME` in
  `src/site.ts`). Namespaces: `network.*` (class-level: feed, search, drafts, users, stats),
  `content.*` (one post: get, create, update, answer, follow-ups, votes, marks), `user.*`,
  `user_profile.*`, `memo.*`, `company_event.*`, `generic.*`, `licensing.*`, `mobile.*`.
- Live updates come over a WebSocket, `wss://push.piazza.com/push/sub/ws?channels=..&signature=..`
  (signature new per connection, from the page's HTML). Not needed for any command: every view is
  also served by an RPC read.

## How the page authenticates
- Cookie session: `piazza_session` is the one that matters (tested with curl: it alone signs in;
  `session_id` alone does not). Others present: `session_id`, `last_piaz_user`, `AWSALB`,
  `AWSALBCORS` (load balancer).
- Every RPC call, reads included, carries the header `csrf-token: <48 hex>`. The page reads it from
  `<meta name="csrf_token" content="...">` of its HTML; it is the same on every page and every load
  of the session. The CLI reads it once from `/account_settings` (`session.tokens.csrf`), stores it
  and uses it until the site rejects it.
- Without the cookie, or without/with a wrong csrf token, a call answers HTTP 200
  `{"result": null, "error_codes": [], "error": "Request not valid"}`. The CLI then refreshes the
  token once and resends (`tokenRejected`); a second refusal is "signed out" (`signedOut`).
- Signed-out pages answer `302 Location: https://piazza.com/` (tested with curl).
- `pz-axi auth import --browser claude` took the session from the desktop app's browser pane in
  1.7 s (5 cookies of piazza.com).

## Where the data is
- Mostly in RPC answers. The page's HTML also carries `window.USER = {...}` (360 KB on the class
  page): the account with every class it ever joined (`networks[]`, 46 keys each), `last_network`,
  emails. The same class list (smaller) is `user_profile.get_profile` → `all_classes` (map by class
  id: num, name, term, student_count, instructors).
- `network.get_my_feed {nid, sort: "date_desc", offset: 0, limit: 170}` is the class feed the page
  loads at start: `feed[]` items (36 keys: `id` (cid), `nr`, `type` note|question|poll, `status`
  active|private, `subject`, `content_snipet`, `folders`, `tags`, `is_new` (unread), `my_post`,
  `modified`, `updated`, `bucket_name` (the week heading: "Pinned", "Today", "Last Week",
  "Week 8/23 - 8/29"), `bucket_order`, `no_answer`, `no_answer_followup`, `num_favorites`, ...)
  plus `more`, `drafts`, `tags.instructor` (folders), `users`, `users_7`, `hof`, `notifications`.
- One post: `content.get {cid, nid, student_view}`. `cid` may be the post id or the post NUMBER
  (`"59"` works). The answer has `history[]` (versions: subject, content (HTML), uid, anon, created),
  `children[]` (answers `s_answer`/`i_answer`, follow-ups `followup` with `children[]` of
  `feedback` replies), `change_log[]`, `tag_good_arr` (endorsements/likes), `config`, `drafts`,
  `is_bookmarked`, `is_pinned`, `my_favorite`, `unique_views`, `bucket_name`.
- Names: answers carry user ids (`uid`); `network.get_users {ids: [...], nid}` → `[{id, name, role,
  admin, photo_url, us, endorser}]`. One call per command for all ids (`people()` in
  `src/piazza.ts`).
- Class landing ("Class at a Glance"): `network.get_instructor_stats {nid}` (total posts,
  contributions, unanswered, response time), `network.get_online_users {nid}`.

## Lists: paging, sort, filter
- The feed: `network.get_my_feed` with `offset`/`limit` and `more: true|false` (no total; the
  page asks `limit: 170` first, then pages with `offset` and `AUTO_LOAD_LENGTH`). Sort is
  `sort: "date_desc"` by default (other orders, filters and search are captured in the walk; see
  the rows). Filters go to `network.filter_feed`, search to `network.search`.
- Error answers come with HTTP 200 and `error` set; `errorOf` in `src/site.ts` maps them:
  "Not enrolled" → FORBIDDEN; "Unknown network", "The post you are looking for cannot be found" →
  NOT_FOUND; "Invalid method class", "Class is no longer active" → PZ_ERROR with the sentence.
  A wrong type in a parameter (`limit: "x"`) is ignored by the site, not refused.

- **Too fast (live, 2026-12-22).** After about 60 `content.get` in a short time the site answers "Sorry, too fast --
  please wait a second and try again" (HTTP 200, `error`): `RATE_LIMITED`; `patiently` in `src/post.ts` waits and asks again.
- What moves a post's row in the feed (live, own @67, 2026-12-22): a followup, a reply, an edited reply, the Resolved
  switch, an answer, good marks, a favorite. What does not: editing a followup, and a helpful mark on a followup. A kept
  copy keyed by the row therefore misses those two (`sync --fresh` reads all again).
- The Filters menu (live, write class, 2026-12-22): Unresolved sends `network.filter_feed {unresolved: 1}` (3 posts).
  `unresolved_followups: 1` (2 posts) belongs to no entry of the menu; the tool sends what the menu sends.
- A professor's feed has no "My Reading List" heading: a reading-list post stands under its date. A student's feed has it.

## Signing in (page and client code only; never sent to the site)
The sign-in page has one form with five fields; its token stands in the page, so the csrf token of a signed-in page is
neither there nor needed (`host: "account"` in `src/site.ts` keeps the kit from asking for one). `src/sign-in.ts` reads the
page, sends the form and keeps the session cookies. Tested against the fake alone. A CAPTCHA or any other extra step is
answered with "sign in with a browser", never worked around.

## Reads that change state (and how to avoid or undo them)
- **Opening a post marks it read (verified live, 2026-12-21, write class, own @7).** After
  `content.mark_unread` the feed showed `is_new: true`; one `content.get {cid: "7", nid}` (by number or
  by id, with or without `student_view`) turned it to `false`. The page sends nothing else when it
  opens a post. So a command that reads an unread post must put the mark back with
  `content.mark_unread {cid}` and say so; "mark read" without showing is `content.view {cid}` (answers
  `"OK"`). In the inactive test class `mark_unread` is refused, so there NEVER call `content.get` on
  unread posts (or any post with `is_new: true` that is not ours).
- The feed and the class landing reads (`get_my_feed`, `get_instructor_stats`, `get_online_users`,
  `get_users`, `memo.get_unread_message_count`) were repeated many times without changing the unread
  marks (`is_new` of unread posts stayed true).
- `network.mark_all {nid, read: "read"}` marks the whole class read: a write, never a side effect.

## The test class is inactive; live writes go to the write class
"This class has been made inactive. No posts will be allowed until an instructor reactivates the
class." In it, content writes AND marks are refused with HTTP 200 `result: null, error: "Class is
no longer active"`: `content.create` (post, followup, reply), `content.answer`, `content.update` (edit,
convert to note), `content.mark_unread`, `content.add_feedback`, `content.bookmark`/`unbookmark`,
`content.mark_resolved`. What still succeeds there (`result: "..."`, `error: null`): `content.mark_favorite`
/`mark_unfavorite`, `network.del_item`/`add_item` (archive), `network.save_draft`/`delete_draft`,
`content.auto_save`/`cancel_edit`, `content.duplicate` (!), `user.set`/`unset`, `user.update`.
The page ignores a refused write until a reload (a refused mark-unread still shows the post unread).

The write class DEMO 100 (`<write class>`, active) is where writes were seen succeeding. The account is
the PROFESSOR there, which changes some answers:
- A post has only the "Instructors' Answer" slot for us; `content.answer` gets `type: "i_answer"` there
  (a student sends `s_answer`, seen in the test class). Answer edits are `content.answer` again with the
  next `revision`.
- The New Post form has no "Show my name as" choice (students: own name, anonymous to classmates,
  anonymous to everyone: `anonymous: "no" | "stud" | "full"`, the enum of the client code; only `"no"` was
  captured)
  and adds instructor posting options (announcement, email now, reading lists, schedule).
- The post and followup menus add Delete, Pin, Lock, User Ban Console; the student menu has none of them.
  `content.delete {cid}` answers `result: "..."`, `error: null` (learned on our reply).
- The feed labels our posts "Instr"; in the test class they carry no such label.
- `network.get_all_users {nid}` is sent when the New Post form opens (instructor; the roster with
  emails). The student form fills the recipients box from `network.get_users`.
- Polls need a paid licence in both classes ("You will need to upgrade ... including polls").

## The professor's version of student rows (instructor walk, 2026-12-21)
By student row id; `seq N` is a ledger request number. The instructor-only features themselves are the rows
of the `instr-*` groups.
- `post-create`: no anonymity choice (`anonymous: "no"`). Post To adds "Individual Student(s) / Instructor(s)"
  (a student gets "Instructor(s)" only), "Class Group" (shown when the poster has groups; students in a group
  get it too) and "Live Q&A session" (only while a session runs, and then pre-selected: `config: {live:
  "<session id>"}`). Posting Options: announcement `config.is_announcement: 1` with top-level
  `prof_override: true`; email now `config.bypass_email: 1`; reading list `config.must_read: true` (with
  `must_read_expire`, `must_read_to_post`); schedule `config.schedule_later: true, schedule_later_time: <ms>`
  with the form's `draftId` (rows `instr-post-*`).
- `post-create-private`, `post-edit`: a private post's audience is `visibility`, a comma list of
  `instr_<nid>` ("All Instructors") and user ids; the professor changes it on edit with `content.update
  {..., visibility}` (seq 492 to instructors, 495 back to `"all"`). Editing a post also drops folder names
  that no longer exist from its `folders`.
- `post-delete`, `followup-delete`: the professor's menus offer "Delete (from everyone's feed)" on any post; a
  modal asks first; then `content.delete {cid}` (seq 438).
- `post-history-hide`: for the professor the history slider's toggle (`toggleHistoryId`) leads to the user ban
  console (`content.ban_user_from_network {cid, idx, days}`); on the professor's own posts it says an
  instructor cannot be banned.
- `post-upvote`: the professor's "good question" is the same `content.add_feedback {cid, type: "tag_good"}`
  (seq 488, undone with `remove_feedback`, seq 489); the post then reads "An instructor thinks this is a good
  question".
- `answer-student`: the professor's slot is the instructors' answer (`type: "i_answer"`, seq 386); it can
  carry a timer that hides it from students for a while (`content.update_timer`, row `instr-timer`).
- `followup-create`: the professor can make a followup visible to instructors only, `config: {ionly: true}`
  (seq 388).
- `post-followup-summary`: instance @23 (six followups, one of them instructors-only). `content.get_followup_summary
  {cid}` (seq 393). Offered when the class's `config.summarize_followups` is on and the post has 5 or more
  followups.
- `folder-summary`: instance: the folder `other` (seven posts). The folder view's "Summarize" (a select in
  `#folders-at-glance`) sends `network.summarize_folder {nid, folder}` (seq 522); it is offered when
  `config.summarize_folders` is on and `folder_data.<folder>.post_count` is above 5, and the answer is kept per
  user in `folder_data.<folder>.summary`.
- `groups`: groups are `config.class_sections {section_list: [{id, name}], allow_enroll}`; instance: the
  group `deneme-grup-2` (the account is a member). The course page's Groups tab joins and leaves:
  `network.manage_users_to_sections {nid, section, join: 1}` or `{..., leave: 1}` (seq 437, 436, as
  professor); a student may join only while `allow_enroll` is 1 (now 0). A group post carries
  `config.feed_groups: "<section id>"` (@25). `network.get_groups` belongs to `teammate-search`.
- `reading-list`: the class switch `config.must_read` is on; instance: @23 and @24 are on the reading list
  (added at creation, seq 398, or later with `content.update {..., must_read: true}`, seq 378). Students
  confirm with `content.confirm_read` (code; the professor has no such button).
- `live-qa`, `live-qa-upvote`: sessions are started and stopped by instructors (`network.set_live_state`,
  row `instr-live-qa`); none is running. The live feed is `network.filter_feed {nid, sort, live: 1}` and
  answers `{feed, live}` (seq 460, 461); instance: @28 in the live feed, sessions `l0`, `l1` ended. The upvote
  `content.upvote {cid}` (seq 449, on @27) is offered only while that question's session is the current one,
  and it cannot be undone.
- `teammate-search`: @5 "Search for Teammates!" is private to instructors in the write class
  (`config.feed_groups: "instr_<nid>"`); `network.get_groups {network_id}` loads the requests (seq 512); the
  instructors' box (`#profs_only`) adds Make Post Public / Private and "Mark all requests as closed". The add
  form fills in the poster's own name and email: replace them. Answers and their removal: `network.add_response`,
  `network.delete_response {group_id, response_id}`, `network.update_group` (code). Instance: the request "deneme hoca"
  (open).
- `stats-class`: for the professor the Statistics tab shows the paid-feature notice
  (`#feature_lock_allow_stats`); `network.get_stats {nid}` is known from the code only, and answered "Method not found: get_stats" in both classes on 2026-12-22.
- `class-landing`: the professor's class page adds Class at a Glance (Needs Attention, instructor
  engagement, licence status), LIVE Q&A, "Class lock options", "Copy Class Demo link" (its `auth` code is
  `USER.networks[].auth`: a secret), and the contribution prompt.
- `feed-view-options`, `feed-drafts-list`: the professor's feed options add "Display student feed"
  (`network.get_my_feed {..., student_view: true}`, seq 484); drafts that carry `scheduled` form the
  Scheduled bin.
- `resources-*`: the professor's course page has edit controls (group `instr-resources`); an announcement
  leaves the course page with `content.unannounce {cid}` sent to `/main/api` (seq 418).
- `account-licence`: the professor gets the same contribution prompt ($1, $2, $3) on the class page
  (`licensing.create_student_license`, a payment).
- Calls of the shared client code (in every bundle) that no row names, none instructor-only:
  `generic.sanitize_html`, `user.get_refreshed_tokens`, `user.mark_seen` / `user.unmark_seen`,
  `user.set_last_saw_job_dropdown`, `user.set_last_saw_resume_dropdown`, `user_profile.add_new_work`.

## Writes: what the site answers (from the write class)
- `content.create` → the new item (post: `nr`, `id`, `history`, `change_log`; followup/reply: the
  child with `uid`, `subject` (HTML), `type`, `children`). Followup: `{nid, cid: <post id>, type:
  "followup", subject, content: "", anonymous, editor, config}`; reply: `{..., cid: <followup id>,
  type: "feedback"}`.
- `content.update` → the whole post (post edit) or the followup; `content.mark_resolved {cid,
  resolved}` → the followup; `content.edit {cid, type}` (sent when an editor opens) → `"..."`.
- `content.duplicate {cid_dupe, cid_to, msg}` MERGES the duplicate into the target: the duplicate
  leaves the feed and its body, answers and followups become a followup of the target. A student
  cannot undo it.
- `generic.upload_paste_file {file: <base64>, type, name, nid}` → `{name, url}` where `url` is
  `/redirect/s3?bucket=uploads&prefix=paste/<uid>/<hash>/<name>`; the editor then inserts a link to it.
- What the site makes of what it gets (live, 2026-12-22): a summary is cut to 100 characters; outside `<md>` blocks a
  text is cleaned as HTML (`a<b and c>d` becomes `a<b>d`), `&lt;` arrives whole; an unknown folder beside a valid one is
  dropped without a word; a post filed in `parent∕child` (U+2215) is filed under `parent` too; a new or replaced file's
  title has `_` for every space and loses every sign but `_ - .`, while `content.update` (rename) and a link's
  or a section's title keep them all.
- `content.auto_save {network_id, cid, type, revision, editor, body}` (null body: discard) keeps a post's drafts under
  `followup`, `<followup id>_feedback`, `s_answer`, `i_answer`, `self` (the post's edit) or the edited item's id.
- `network.mark_all {nid, read: "read"}` (the page asks `confirm("Mark all posts as read?")` first).
- `user.update {email_prefs: {<nid>: {4 keys}}}` saves one class's email settings and answers the whole
  `USER` object (350 KB). The same method takes `{name, email}`, `{addEmail, old_pass}` and
  `{old_pass, pass}` (client code only, never sent).
- Theme and compact mode: `user.set {stat, val}` / `user.unset {stat}`.
- Marks (write class, own @7): `content.add_feedback {cid, type}` and its undo `content.remove_feedback
  {cid, type}` (type `tag_good` for a post or followup, `tag_endorse` for an answer, per the client
  code), `content.bookmark`/`unbookmark {cid}`, `content.mark_favorite`/`mark_unfavorite {cid}`: all answer
  `result: "..."`, `error: null`.

## Other client code (account bundle `packs/js/account-<hash>.chunk.js`)
`network.drop {nid}` (drop class), `user.remove_email`, `user.remove_photo {nid}`, photo upload
`POST /upload/upload_photo?uid=<uid>&ret_user_info=true` (multipart `photo`, `name`, `uid`),
`user.set_network_topbar_color {network_id, color}`, `user.update_push_settings`,
`user_profile.accept_tos` + `opt_in` / `opt_out` (Piazza Network), `company_event.toggle_event_emails
{turn_off}`, `user.logout {}`, `generic.bug_report {details, email, nid}`.
