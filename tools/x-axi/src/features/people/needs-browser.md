# people: what needs a browser

## person-unblock: Unblock a person

where: the person's profile, the button Unblock
why: X takes the block over HTTP, but answers the unblock (`/1.1/blocks/destroy.json`) with 404 "that page does not exist", as it does with a repost: it wants the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi people unblock <person>`: it says whether the person is blocked at all, and prints the page and these steps. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops. When it says `outcome: no-op`, there is nothing to do: stop.
2. Open that address (`https://x.com/<name>`) in a browser that is signed in to X.
3. Press the button "Unblock @name" at the top of the profile.
4. The question "Unblock @name?" comes: press "Unblock" in it.
inputs: The person.
verify: `x-axi people unblock <person>` says `is not blocked (no-op)`, and `x-axi people blocked` does not list the person any more. A follow that the block ended does not come back.
axi_help: `x-axi people unblock <person>` checks before and after; `x-axi people blocked` lists the blocked accounts.
