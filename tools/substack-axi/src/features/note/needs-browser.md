# note: what needs a browser

## note-post: Publish a note: text, pictures, a link, a poll

where: `/home`, the composer
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi note post --text '<text>'` (with `--image`, `--link` or `--poll`). It keeps the note as a draft over HTTP, publishes nothing and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page` in a browser that is signed in to Substack. The window 'New note' opens with the draft in it.
3. Compare the text with the printed `draft`, then press 'Post' in the window once. 'Note sent' appears.
inputs: The text; the files of the pictures; a link; the answers of a poll. A poll stands alone: the page drops it when a picture or a link hangs on the same note.
verify: `batch` ends with `done`. The note keeps the draft's id: `substack-axi note view c-<id>` shows it.
axi_help: `substack-axi note delete c-<id>` takes the note back, `substack-axi drafts delete <id>` the draft.

## note-reply: Answer a note

where: a note, Leave a reply
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi note reply <note> --text '<text>'`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page` and press 'Leave a reply...' below the note. A window opens.
3. Put the printed `text` into it, unchanged.
4. Press 'Post' once. 'Reply sent' appears.
inputs: The note and the text.
verify: `batch` ends with `done`; otherwise `substack-axi note replies <note>` lists the answer.
axi_help: A comment under a post needs no browser: `substack-axi post comment`. `substack-axi note delete c-<id>` takes the answer back.

## note-video: Publish a note with a video

where: `/home`, the composer, Video
why: The page cuts the video into parts, uploads them to a video service and publishes the note itself, which it may do and a program may not.
steps:
1. Open `https://substack.com/home?action=compose` in a browser that is signed in to Substack.
2. Press the video button below the text box and choose the file. An automated browser gives the path to the file input of the window instead.
3. Type the text and wait until the preview plays.
4. Press 'Post' once. 'Note sent' appears.
inputs: The file and the text.
verify: `substack-axi people notes me --limit 1` shows the note.
axi_help: `substack-axi note delete c-<id>` takes it back.
