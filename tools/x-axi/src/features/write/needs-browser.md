# write: what needs a browser

## write-post: Post a text

where: the composer, Post
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Take the text exactly as the owner gave it. A post is public the moment it is sent.
2. Run `x-axi write post --text '<text>'`, or `--text-file <path>` for a text with line breaks or quotes. It checks the length for this account and prints the text, the address of the composer (`page`), the account and the read-back command. It posts nothing and exits with 1. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops. Its last call answers `made: <address>`, the new post.
3. Open `page` in a browser that is signed in to X as the printed account. It is `https://x.com/compose/post?text=<the text, URL-encoded>`: a window "Create post" opens with the text in it. For a long text the address holds no text: click the box "What's happening?" and paste the text whole.
4. Compare the text in the box with the one the owner gave. If a list of names or hashtags is open under the box, close it with a click beside it, not with Enter: Enter takes the first suggestion into the text.
5. Press "Post" in the window once. Home lies behind the window and has a grey "Post" of its own: in a list of the page's buttons it is the first, the one of the window the last. If the button of the window is grey, the text is empty or too long; do not press it again and again.
6. Never press "Boost", and close a window that offers to boost the post or to buy Premium: that costs money.
inputs: The text.
verify: The window closes and the page goes back to Home (a message "Your post was sent." may show for a moment). Then run `x-axi people posts me --limit 3 --full --fresh`: the text stands there with a new id. Go by the text and the time: for some seconds the list still has an older post at the top. If it does not after 15 seconds, look at the own profile page before you post again, or it is posted twice.
axi_help: `x-axi write post` checks text and files and prints page and steps; `x-axi write delete <id>` takes a post back.

## write-media: Post with pictures or video

where: the composer, Add media
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi write post --text '<text>' --media <path> --media <path>` (up to 4 files, in the order of the post). It checks that every file exists, is a JPG, PNG, WEBP, GIF, MP4 or MOV, and fits the size and length X allows this account; read its `notes`. It prints `batch` (up to the files), `then_upload` (the paths, for the browser tool's upload call) and `batch_2` (the rest).
2. Open the printed `page` as for write-post and compare the text.
3. Press "Add media" in the row of small buttons under the text box and choose the files. An automated browser cannot use the file window: give the paths to the file input (`input[type=file]`) of the window instead; the page has two, the first belongs to Home behind the window. In the test of 2026-12-22 the upload call of the browser tool did not return, twice, with nothing sent. If yours hangs or fails, do not try again and again: leave the window open and ask the user to choose the file there, then go on with the next step.
4. Wait until every file has its preview and no progress is shown. A video is uploaded and then processed; "Post" stays grey until that is done.
5. Check the number and the order of the previews. Where the owner gave a description for blind people, press the description button on the picture, type it and save.
6. Press "Post" once. Close any offer to boost the post.
inputs: The text (may be empty when there is a file) and the paths of the files.
verify: `x-axi people posts me --limit 3 --full --fresh` shows the new post, and `attached` has one entry for each file.
axi_help: `x-axi write post --media` checks the files; `--media` works the same for `write quote`, `write comment` and, as `<n>:<path>`, for `write thread`.

## write-thread: Post a thread

where: the composer, Add another post
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi write thread --post '<first>' --post '<second>'`, or `--text-file <path>` with a line of three dashes between two posts. It checks each post and prints them with numbers. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops.
2. Open the printed `page`: the composer opens with the first text in it.
3. Add the files of the first post, if it has any, as for write-media.
4. Press "Add another post" (the plus beside "Post"). A new empty box opens below; it has the focus, and "Post" becomes "Post all". Paste the second text, then add its files. Repeat for each post. "Add media" always adds to the box that has the focus: click into the right box first.
5. Scroll through the composer: the number of boxes, their order and their texts must be those that the command printed.
6. Press "Post all" once. The posts are sent one after the other: do not leave the page before the window closes.
inputs: The texts, in order, and the files with the number of their post.
verify: The window closes. After up to 15 seconds `x-axi people posts me --limit <number + 2> --full --fresh` shows the first post; `x-axi post thread <its id>` prints all of them in order. If some are missing, add them as comments under the last one that is there (`x-axi write comment`), not as a new thread.
axi_help: `x-axi write thread` checks all posts at once and prints the steps for each.

## write-quote: Quote a post

where: a post, the repost button, Quote
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi write quote <post> --text '<text>'`. It reads the post, so that you can see that it is the right one, says when X does not let this account quote it, and prints the page. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops.
2. Open the printed `page`, `https://x.com/compose/post?quote_tweet_id=<id>&text=<the text, URL-encoded>`: the composer opens with the text, and a frame below it shows the post. The frame is grey and empty for some seconds: wait until the name and the text of the post are in it.
3. If there is no such frame, close the composer without saving, open `https://x.com/i/status/<id>`, press the button with the two arrows under the large post, choose "Quote" (not "Repost") and paste the text.
4. Compare the text and the post in the frame, then press "Post" in the window once. Close any offer to boost the post.
inputs: The id or link of the post, and the text.
verify: After up to 15 seconds `x-axi people posts me --limit 3 --full --fresh` shows the new post, and `attached` says `quotes @<name> <id>`; `x-axi post quotes <id>` has it sooner.
axi_help: `x-axi write quote` checks the post and the text; for sharing without a text there is `x-axi react repost`.

## write-comment: Comment on a post

where: a post, the reply box
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi write comment <post or comment> --text '<text>'`. It reads the post, says when its author limited who can reply, and prints the page. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops. To answer a comment give the comment's own id (`x-axi comments <post>` prints them).
2. Open the printed `page`, `https://x.com/compose/post?in_reply_to=<id>&text=<the text, URL-encoded>`: a window opens with the text; the post and "Replying to @<name>" above it come a few seconds later, so wait for them.
3. If the window shows no post, close it without saving, open `https://x.com/i/status/<id>`, click the box "Post your reply" under the large post and paste the text. The large post is the one with this id; those above it are what it answers.
4. Check the name after "Replying to": those people are told of the comment. Compare the text, then press "Reply" once; the window closes.
inputs: The id or link of the post or comment, and the text.
verify: `x-axi people replies me --limit 3 --full --fresh` shows the comment below the post it answers.
axi_help: `x-axi write comment` checks the post, the text and the files; `x-axi write delete <id>` takes a comment back.

## write-poll: Post with a poll

where: the composer, Add poll
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi write post --text '<question>' --poll '<choice>' --poll '<choice>' --poll-for 3d` (2 to 4 choices of 1 to 25 characters; 5 minutes to 7 days, one day without the flag). It checks them and prints page and steps. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops. With another time than one day the batch ends before "Post": set the time by hand (step 4), then post.
2. Open the printed `page` as for write-post and compare the question.
3. Press "Add poll" in the row of small buttons under the text box. Two fields open, "Choice 1" and "Choice 2"; "Add choice" gives up to two more, "Choice 3 (optional)" and "Choice 4 (optional)". Write one choice into each. A poll goes with no pictures in the post, no quote and no schedule.
4. The button below the choices says "Ends in 24h". For another time press it: a calendar with a day and a time opens, set to one day from now. Choose the day (and the time) at which the poll shall end, and confirm. The button then says for example "Ends in 3d"; up to two days it counts in hours ("Ends in 36h").
5. Compare the choices and the time with the printed ones: a poll cannot be changed after it is posted. Press "Post" in the window once. Close any offer to boost the post.
inputs: The question, the choices in order, how long the poll runs.
verify: `x-axi people posts me --limit 3 --full --fresh` shows the new post; `x-axi post <its id>` prints `poll` with the choices and when it ends.
axi_help: `x-axi write post --poll` checks the choices and the time and prints the steps.

## write-who-can-reply: Limit who can reply while posting

where: the composer, the lock at the right end of the row of small buttons
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi write post --text '<text>' --who-can-reply <who>`; `<who>` is everyone, verified, following, network, mentioned or subscribers. It prints page, steps and the name of the entry in X's menu. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops.
2. Open the printed `page` as for write-post and compare the text.
3. At the right end of the row of small buttons under the text is an icon without words, an open lock with the label "Who can reply: Everyone" (tooltip and accessible name). While a choice of a poll is empty the row is hidden: fill in the poll first. Press the icon. A menu "Who can reply?" opens: choose the entry that the command names. When it is not there, X does not offer it to this account: stop and ask the owner.
4. Check that the label of the icon now says it, then press "Post" in the window once. Close any offer to boost the post.
inputs: The text and who can reply.
verify: `x-axi post <the new id>` prints `who_can_reply`; for everyone the line is missing.
axi_help: `x-axi write post --who-can-reply` prints the steps; for a post that is there: `x-axi manage who-can-reply <post> <who>`.

## write-community: Post into a community

where: the composer, the audience; `/i/communities/<id>`
why: X answers this request 200 with an id and publishes nothing when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi write post --text '<text>' --community <id, link or name>`. It checks that the owner is a member and prints the rules of the community, page and steps. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops. The community was chosen in the page on 2026-12-22 and the post discarded; nothing was sent to one yet.
2. Compare the text with the rules: the moderators remove a post that breaks them. The members of the community see it.
3. Open the printed `page` as for write-post. Press the button at the top of the composer that says who sees the post ("Choose audience: Everyone") and choose the community under "My Communities".
4. Check that the composer says "Posting to <name>", compare the text, then press "Post" in the window once. Close any offer to boost the post.
inputs: The text and the community.
verify: `x-axi communities read <community> --sort latest --limit 5` shows the new post by the owner, and `x-axi post <its id>` says `in_community`.
axi_help: `x-axi write post --community` checks membership and rules and prints the steps; `x-axi communities` lists the own communities.
