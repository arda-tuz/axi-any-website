# messages: what needs a browser

## messages-send: Write a message

where: `/chat/<id>`, the text box; a profile, Message
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi messages send <to> --text '<text>'`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page`. For a person without a conversation it is their profile: press 'Message' beside the name.
3. Put the printed `text` into the box 'Write a message...', unchanged.
4. Press the arrow beside it once: the box is empty again and the message stands above it.
inputs: The person or the conversation, and the text.
verify: `batch` ends with `done`; otherwise `substack-axi messages view <conversation>` shows the message on top.
axi_help: `substack-axi messages delete <conversation> <message>` deletes it for both sides.

## messages-edit: Change an own message

where: a message, the three dots, Edit
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi messages edit <conversation> <message> --text '<text>'`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page`, point at the message, press the three dots beside it, then 'Edit'. The window 'Edit message' opens.
3. Replace its text with the printed `text`, then press 'Save changes'.
inputs: The conversation, the message and the new text.
verify: `substack-axi messages view <conversation>` shows the new text.
axi_help: Without an entry 'Edit' the other side has not accepted the conversation yet: delete the message and send a new one.

## messages-react: React to a message

where: a message, Add reaction
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi messages react <conversation> <message> --with <name>`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page`, point at the message and press 'Add reaction' beside it.
3. Press the printed `sign` in the window; when it is not among the first, search for its name.
inputs: The conversation, the message and the name of the reaction (`substack-axi chat reactions --search <word>`).
verify: `substack-axi messages view <conversation>` shows the reaction at the message.
axi_help: `substack-axi messages unreact` takes it back without a browser.

## messages-pin: Keep a conversation on top

where: a conversation, the three dots, Pin
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi messages pin <conversation>`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page` and press the three dots above the conversation, then 'Pin'.
inputs: The conversation.
verify: `substack-axi messages` says `pinned` in its row.
axi_help: `substack-axi messages unpin` takes it back without a browser.

## messages-mute: No notifications of a conversation

where: a conversation, the three dots, Mute
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi messages mute <conversation>`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page` and press the three dots above the conversation, then 'Mute' and, in the menu beside it, the printed time: 'For 1 hour', 'For 8 hours', 'For 24 hours' or 'Until I change it'.
inputs: The conversation; `--for 1h`, `8h` or `24h`.
verify: `substack-axi messages` says `muted` in its row.
axi_help: `substack-axi messages unmute` takes it back without a browser.

## messages-seen: Mark a conversation as read or unread

where: opening it; the three dots, Mark as unread
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi messages seen <conversation>` or `substack-axi messages unseen <conversation>`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. To mark it as read, open the printed `page`: that is all.
3. To mark it as unread, open the printed `page` and press the three dots above the conversation, then 'Mark as unread'.
inputs: The conversation.
verify: `substack-axi messages --tab unread` lists it, or no longer.
axi_help: Reading with `substack-axi messages view` never marks anything.

## messages-answer-request: Accept or refuse a message request

where: `/chat`, Requests, a conversation
why: Substack answers this request with 403 when it does not come from its own page; the tool does not imitate the page.
steps:
1. Run `substack-axi messages accept <conversation>` or `substack-axi messages refuse <conversation>`. It checks everything, sends nothing of this step and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open the printed `page` and press 'Accept' or 'Delete' below the messages. A window asks once more.
3. Press 'Accept' or 'Delete' in the window.
inputs: The conversation (`substack-axi messages requests`).
verify: `substack-axi messages requests` no longer lists it.
axi_help: `substack-axi messages view <conversation>` reads the request without answering it.
