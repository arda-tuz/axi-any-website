# instr-class: what needs a browser

## instr-licence-manage: Buy a Piazza licence and manage the licences bought

where: https://piazza.com/license_portal (user menu, Piazza License Portal)
why: the card is typed into the payment provider's own frame (the page loads js.stripe.com/v3), which hands the page a token made in the browser; no request of the site takes card data. The lists that give, extend or revoke licences show only what was bought there
steps:
1. Run `pz-axi instr-class licence-portal` to see the prices, the school's terms and the licences the account has.
2. Open https://piazza.com/license_portal in a browser that is signed in to the account.
3. Choose the licence type (Individual, Multiple or Department), the class size and the term, and check the price and the tax it shows.
4. Let the account's owner type the card or ask for an invoice, and confirm the purchase: never do this for them.
5. For a licence that was bought, use its row in the same page to give it to other instructors, change its term, revoke it, or add an administrator.
inputs: the licence type, the class size, the term, the payment by the account's owner; for a given licence the instructors' email addresses
verify: `pz-axi instr-class licence-portal` lists the licence, and `pz-axi instr-class settings` shows the class's licence
axi_help: `pz-axi instr-class licence-portal` before and after; `pz-axi instr-class licence-code <code>` uses a department's licence code on a class
