import { at, dict, dicts, head, moves, str, view, type Command, type Dict } from "axi-site-kit";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { BIN, known, PAGE, plan as planOf, publicData, sizes } from "./space.ts";

const sum = (cents: unknown, currency: unknown): string => (known(cents) === undefined ? "-" : `${((known(cents) as number) / 100).toFixed(2)} ${str(currency, "")}`.trim());
const day = (when: unknown): string => str(when).slice(0, 10) || "-";

export const plan: Command = {
  spec: { path: "workspace plan", summary: "Plan, bill, invoices, and what is used of blocks, storage, Notion AI and meeting notes", notes: ["Reads only: the plan and the card are changed on the page"], examples: [`${BIN} workspace plan`], screen: "item" },
  run: async () => {
    const space = await currentWorkspace();
    const body = { spaceId: space.id };
    // Only an owner sees the bill; everybody sees the rest.
    const none = (): Dict => ({});
    const [open, size, subscription, billing, ai, notes] = await Promise.all([
      publicData(space.id),
      sizes(space.id),
      api.call("space-subscription", { body }).then(dict, none),
      api.call("space-billing", { body }).then(dict, none),
      api.call("space-ai", { body }).then(dict, none),
      api.call("space-transcription", { body }).then(dict, none),
    ]);
    const bill = dict(billing.billingData);
    const current = dict(bill.subscription);
    const items = dicts(current.items).map((item) => ({ product: str(at(item, "price.product"), str(item.id)), price: `${sum(at(item, "price.unitAmount.amount"), at(item, "price.unitAmount.currencyCode"))} a ${str(at(item, "price.billingInterval"), "month")}`, number: known(item.quantity) ?? "-", until: day(item.currentPeriodEnd) }));
    const invoices = dicts(bill.invoices).map((one) => ({ date: day(one.createdAt), due: sum(one.amountDue, one.currency), paid: sum(one.amountPaid, one.currency), status: str(one.status, "-") })).sort((a, b) => b.date.localeCompare(a.date));
    return {
      ...head(view(`plan of '${space.name}'`), { page: PAGE }),
      plan: planOf(open),
      state: str(current.status, str(subscription.type, "-")).replace(/_/g, " "),
      you: str(open.membershipType, "-").replace(/_/g, " "),
      people: { members: open.memberCount ?? "-", owners: open.ownerCount ?? "-", guests: open.guestCount ?? "-" },
      next_bill: day(current.currentPeriodEnd),
      bill_to: str(bill.email, "-"),
      items: items.length ? items : "none: nothing is paid for",
      used: {
        blocks: size.blocks,
        storage: size.storage,
        ai_free_credits: `${known(at(ai, "basicCredits.spaceUsage")) ?? "-"} of ${known(at(ai, "basicCredits.spaceLimit")) ?? "-"}`,
        ai_paid_credits_left: known(at(ai, "premiumCredits.totalCreditBalance")) ?? "-",
        meeting_notes_minutes: known(notes.usage) === undefined ? "-" : `${Math.round((notes.usage as number) / 60)}${known(notes.limit) === undefined ? "" : ` of ${Math.round((notes.limit as number) / 60)}`}`,
      },
      invoices: invoices.length ? invoices : "none",
      ...moves([{ action: "see all workspaces", command: `${BIN} workspace` }], ["change the plan or the card: only on the page, under Settings, Upgrade plan and Billing"]),
    };
  },
};
