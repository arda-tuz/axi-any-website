# notifications: what needs a browser

## notifications-list: Notifications: all, responses

where: `/me/notifications`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi notifications list --responses` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the tab 'Responses'
4. Read the text of the page
inputs: Nothing.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi story responses <story>` shows a response in its place.
