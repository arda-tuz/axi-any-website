# drafts: what needs a browser

## drafts-save: Save a post, a thread, a comment or a quote as a draft

where: the composer, Close, Save
why: X answers this request "You have reached your daily limit for sending Tweets and messages" (344). It was sent once, on an account that had hardly written that day, without the header that its page computes against automation: most likely that is the reason, as with posts. This tool does not imitate that header.
steps:
1. Run `x-axi drafts save --text '<text>'` (`--text-file <path>` for line breaks; `--post` once for each post of a thread; `--answers <post>`, `--quotes <post>`). It checks the length and the named posts, and prints the text, the address of the composer (`page`), the account and the read-back command. It saves nothing and exits with 1. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops.
2. Open `page` in a browser that is signed in to X as the printed account. A window with an empty composer opens: paste the text whole. Never put the text into the address instead: X takes such a text for untouched and closes the window without asking to save it.
3. Compare the text with the printed one. For a thread press "Add another post" (the plus) and paste the next text into the new empty box; repeat for each.
4. Never press "Post": that publishes. Press the X in the corner of the window. It asks "Save post?": press "Save". "Discard" throws the text away.
inputs: The text or texts; the post it answers or quotes, if any.
verify: `x-axi drafts --full` shows the text at the top.
axi_help: `x-axi drafts save` checks the text and prints page and steps; `x-axi drafts edit` and `x-axi drafts delete` try it over HTTP, and print the steps for the page when X refuses them too.
