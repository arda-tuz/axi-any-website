# story: what needs a browser

## story-page: Read any other story: older ones, member stories, with the page around it (`story view` prints the call)

where: the page of a story
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story view @ann_reed/0a1b2c3d4e5f --page` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the text of the page. A member story ends early for a reader who is no member
inputs: The story.
verify: The answer of the last call of `batch` is the content. A member story ends early for a reader who is no member.
axi_help: `medium-axi story view <story>` reads a story that its feed holds at once, without a browser.

## story-responses: Read the responses

where: a story, the speech bubble
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story responses @ann_reed/0a1b2c3d4e5f` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the button with the speech bubble ('responses')
4. Read the rows, scroll down until 20 stand there or none come any more
inputs: The story.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi story respond` answers.

## story-clap: Clap, and take the claps back

where: a story, the clapping hands; its menu, Undo claps
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story clap @ann_reed/0a1b2c3d4e5f --times 3` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the clapping hands 3 times
4. The menu 'More options' then has the line 'Undo claps'
inputs: The story, and how many claps (1 to 50).
verify: `batch` ends with `done` when the menu of the story has the line Undo claps.
axi_help: `medium-axi story unclap <story>` takes them all back.

## story-respond: Answer a story, or a response to it

where: a story, the speech bubble
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story respond @ann_reed/0a1b2c3d4e5f --text "Thank you"` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the speech bubble ('responses')
4. Put the printed `text` into 'What are your thoughts?', unchanged
5. Press 'Respond' once. The response then stands on top of the list
inputs: The story and the text; with `--to` words of the response to answer.
verify: `batch` ends with `made: <address>` of the new response.
axi_help: `medium-axi story delete-response <story> --text "<words>"` deletes it.

## story-delete-response: Delete an own response

where: an own response, its three dots
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story delete-response @ann_reed/0a1b2c3d4e5f --text "Thank you"` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the speech bubble ('responses')
4. Find the own response with the words 'Thank you' (it is marked 'You') and press its three dots ('Response options')
5. Press 'Delete response', then 'Delete Response' in the question that follows
inputs: The story and words that stand in this response only.
verify: `batch` ends with `done` when the words are gone.
axi_help: There is no way back.

## story-save: Save to a list, take out of a list

where: a story, the bookmark
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story save @ann_reed/0a1b2c3d4e5f --list Agents --only` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the bookmark. A story that was not saved is in 'Reading list' at once, and the owner's lists open with a box for each
4. Tick 'Agents' if it is not ticked
5. Untick 'Reading list'
inputs: The story and the name of the list (the reading list without one).
verify: `batch` ends with `done` when the box of the list is ticked.
axi_help: `medium-axi library lists` shows the lists.

## story-repost: Repost, with or without a note, and take it back

where: a story, the two arrows
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story repost @ann_reed/0a1b2c3d4e5f` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the two arrows ('Repost')
4. Press 'Repost' in the menu
inputs: The story, and the note if there is one.
verify: `batch` ends with `done` when the button is called Repost options.
axi_help: `medium-axi story unrepost <story>` takes it back.

## story-less: Show less like this, mute the topics of a story

where: a story, the three dots
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story less @ann_reed/0a1b2c3d4e5f` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'More options' (three dots) beside the story's buttons
4. Press 'Show less like this'
inputs: The story.
verify: The menu closes.
axi_help: `medium-axi topic unmute <topic>` takes a muted topic back.

## story-mute-pub: Mute the publication of a story, and take it back

where: a story, the three dots
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi story mute-pub @ann_reed/0a1b2c3d4e5f` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'More options' (three dots) beside the story's buttons
4. Press 'Mute publication'. The line is then called 'Unmute publication'
inputs: A story of the publication.
verify: `medium-axi feed tuning --show muted` lists the publication.
axi_help: `medium-axi story unmute-pub <story>` takes it back.

## story-report: Report a story

where: a story, the three dots, Report story
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Open the story in the browser that is signed in to Medium
2. Press 'More options' (three dots) beside the story's buttons
3. Press 'Report story', choose the reason and send it
inputs: The story and the reason.
verify: The window says that the report was received.
axi_help: `medium-axi people mute <writer>` and `medium-axi people block <writer>` keep a writer away without a report.

## story-highlight: Highlight a passage, or answer one

where: a story, select text
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Open the story in the browser that is signed in to Medium
2. Select the passage with the mouse. A small bar opens above it
3. Press the marker pen to highlight it, or the speech bubble to answer it
inputs: The story and the passage.
verify: The passage is coloured; `medium-axi library highlights` lists it.
axi_help: `medium-axi story view <story> --page` gives the text to find the passage in.

## story-response-clap: Clap for a response, or for a list

where: a response, the clapping hands; the page of a list
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Open the story and press the speech bubble, or open the page of the list
2. Press the clapping hands below the response, or beside the name of the list
inputs: The response or the list.
verify: The number beside the hands goes up by one.
axi_help: `medium-axi story responses <story>` lists the responses.
