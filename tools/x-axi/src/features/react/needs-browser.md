# react: what needs a browser

## react-repost: Repost a post

where: a post, the repost button (two arrows) under it, Repost
why: X answers this request with an empty 404 when it lacks the header that its page computes against automation; this tool does not imitate that header.
steps:
1. Run `x-axi react repost <id>`: it prints the post, so that you can check that it is the right one, and the exact address of its page. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops. When it says `outcome: no-op`, the post is reposted already: stop.
2. Open that address (`https://x.com/<name>/status/<id>`) in a browser that is signed in to X. The post itself is the large one; replies are below it, and the post it answers can be above it.
3. Under that large post press the button with the two arrows. It stands between the reply button and the heart, and its label is the number of reposts and "Repost" ("0 reposts. Repost"); at 0 no number is drawn. On an own post do not press "Boost".
4. A small menu opens: choose "Repost". Do not choose "Quote", which opens a composer for a new post.
5. If a window offers to boost or promote the post, close it: that costs money.
inputs: The post's id or link.
verify: The arrows are green, the label says "Reposted" and the number is one higher. Then run `x-axi react repost <id>` again: `it is reposted already (no-op)` means that X has it.
axi_help: `x-axi react repost <id>` checks before and after; `x-axi react unrepost <id>` undoes it without a browser. In every list the column `you` says `reposted`.
