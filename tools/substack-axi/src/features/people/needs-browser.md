# people: what needs a browser

## people-followers: Who follows somebody, and whom they follow

where: `/@<handle>/followers`, `/@<handle>/following`
why: Substack puts a check for a browser in front of this one list; the tool does not get around it.
steps:
1. Run `substack-axi people followers <person>` (with `--following` for the other list). It checks the person, prints the address of the list as `page` and exits with 1 and `code: NEEDS_BROWSER`.
2. Open the printed `page` in a browser that is signed in to Substack. A window opens with the tabs Subscribers, Followers and Following: read its text, and scroll inside it for more.
inputs: The person.
verify: The number above the list is the one that `substack-axi people view <person>` prints as `followers`.
axi_help: `substack-axi people view` gives the number, and those of the followers you know, without a browser.
