# write: what needs a browser

## write-edit: Change the text of an own post in its first 15 minutes

where: the post, More, Edit
why: Threads answers this request to a program with success and changes nothing. The tool does not imitate the page.
steps:
1. Run `threads-axi write edit <post> --text '<text>'`. It checks the owner, the 15 minutes and the length, sends nothing and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page` in a browser that is signed in to Threads.
3. Press the three dots of the post, then 'Edit'. The time that is left stands behind the word.
4. Replace the text in the window with the printed `text`, unchanged, and press 'Done' once. The post behind the window shows the new text at once.
inputs: The post and the whole new text.
verify: `batch` ends when the post shows the new text; `threads-axi post view <post> --fresh` reads it back, with `edited` in the note.
axi_help: After 15 minutes nobody can edit: `threads-axi write delete <post>`, then write it anew.
