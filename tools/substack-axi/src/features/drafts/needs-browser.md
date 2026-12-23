# drafts: what needs a browser

## drafts-publish: Publish a draft now

where: `/home?action=compose&draftId=<id>`, Post
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi drafts publish <draft>`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page` in a browser that is signed in to Substack. The window 'New note' opens with the draft in it.
3. Compare the text with the printed `draft`, then press 'Post' in the window once. 'Note sent' appears.
inputs: The id of the draft (`substack-axi drafts list`).
verify: `batch` ends with `done`. The note keeps the draft's id: `substack-axi note view c-<id>` shows it.
axi_help: `substack-axi note delete c-<id>` takes it back; `drafts schedule` publishes later without a browser.
