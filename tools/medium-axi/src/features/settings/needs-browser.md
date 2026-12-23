# settings: what needs a browser

## settings-view: The settings, to read

where: `/me/settings/<tab>`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi settings view --tab privacy` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the text of the page
inputs: Which page.
verify: The answer of the last call of `batch` is the content.
axi_help: Changing a setting is a click on that page.
