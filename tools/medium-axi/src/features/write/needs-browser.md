# write: what needs a browser

## write-list: The own stories: drafts, scheduled, published, unlisted, submissions

where: `/me/stories`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write list --tab published` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 30 stand there or none come any more
inputs: Which tab.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi write new` begins a draft.

## write-new: Write a draft

where: `/new-story`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write new --title Herbs --text "Basil and **mint**"` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Write the title into 'Title' and the text below it
4. Wait for 'Saved' beside 'Draft'; the address then holds the id of the draft
inputs: The title and the text as Markdown.
verify: `batch` ends with `made: <address>`, which holds the id of the draft.
axi_help: `medium-axi write publish <id>`, `medium-axi write delete <id>`.

## write-edit: Change the text of a draft or a story

where: the editor
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write edit 0a1b2c3d4e5f --title Herbs --text Basil` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Select everything in the editor and put the new title and text in its place
4. Wait for 'Saved'
inputs: The story, its title and its whole new text.
verify: `batch` ends with `done` when Medium says Saved.
axi_help: A published story shows the change only after Save and publish in the editor.

## write-publish: Publish a draft, with topics, with or without the mail

where: the page Publish of a draft
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write publish 0a1b2c3d4e5f --topic writing --quiet` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Type 'writing' into 'Add a topic...' and press it in the list that opens
4. Untick 'Notify your subscribers'
5. Press 'Publish' once. The story opens with 'Your story is published!'
inputs: The draft, up to five topics.
verify: `batch` ends with `made: <address>` of the story.
axi_help: `medium-axi write delete <story> --published` deletes it.

## write-schedule: Publish a draft later

where: the page Publish of a draft, Schedule for later
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write schedule 0a1b2c3d4e5f --at "2027-01-04 09:00"` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'Schedule for later'
4. Press the day and time below 'Schedule a time to publish': a calendar opens
5. Go to 01/2027 with the arrow on its right, press 4, then 09 in the left column and 00 in the right one
6. See that the line says 1/4/2027 and the time, then press 'Schedule to publish'
inputs: The draft, day and time in the time zone of the page.
verify: `medium-axi write list --tab scheduled` shows the time.
axi_help: Cancel scheduling: the menu of the story in that list, Review scheduled story.

## write-delete: Delete a draft or a story

where: `/me/stories`; the page of the story
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write delete 0a1b2c3d4e5f --published` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the three dots of the story ('More options')
4. Press 'Delete story', then 'Delete' in the question that follows
inputs: The story, and `--published` when it is.
verify: `medium-axi write list` lacks it.
axi_help: There is no way back.

## write-import: Take a text from another site as a draft

where: `/p/import`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write import https://herbs.example/basil` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Put https://herbs.example/basil into the box
4. Press 'Import'; the draft then opens in the editor
inputs: The address of the text.
verify: `batch` ends with `made: <address>` of the draft.
axi_help: Medium says Import failed for a page it cannot read; then `medium-axi write new --text-file`.

## write-stats: Numbers of the own stories, the audience

where: `/me/stats`, `/me/audience`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi write stats --audience` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the text of the page
inputs: Nothing.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi write list --tab published` lists the stories.

## write-pictures: Pictures, films and embeds in a story, its cover, its address and other settings

where: the editor, the plus sign; the three dots, More settings
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Open `https://medium.com/p/<id>/edit`
2. Click into an empty line and press the plus sign, then the picture, the film or the link
3. For the address, the canonical link and who may answer: the three dots, More settings
inputs: The draft and the files.
verify: The picture stands in the editor and Medium says Saved.
axi_help: `medium-axi write new` makes the draft with its text.
