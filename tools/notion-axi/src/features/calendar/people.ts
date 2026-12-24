import { dicts, str, usage } from "axi-site-kit";
import { users } from "../../props.ts";
import { ask } from "./events.ts";
import { plain } from "../../names.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The address of a person: as given, or of somebody of the workspace or of the contacts by name. */
export async function emailOf(text: string): Promise<string> {
  const given = text.trim();
  if (EMAIL.test(given)) return given;
  const low = plain(given.replace(/^@/, ""));
  const inside = (await users()).filter((one) => one.email && plain(one.name) === low);
  if (inside.length === 1) return (inside[0] as { email: string }).email;
  const contacts = await contactsOf([given]);
  const exact = contacts.filter((one) => plain(one.name) === low);
  if (exact.length === 1) return (exact[0] as { email: string }).email;
  const near = [...inside, ...(exact.length ? exact : contacts)];
  return usage(near.length > 1 ? `'${given}' can be several people` : `nobody is called '${given}'`, near.length ? near.slice(0, 10).map((one) => `${one.email}  ${one.name}`) : ["Give the address: ada@example.com"]);
}

export async function contactsOf(words: string[]): Promise<Array<{ name: string; email: string; account: string }>> {
  const answer = await ask("mcp-calendar-list-contacts", { queries: words });
  return dicts(answer.accounts).flatMap((account) => dicts(account.contacts).map((one) => ({ name: str(one.displayName, str(one.name)), email: str(one.email, str(dicts(one.emails)[0]?.email)), account: str(account.email) })));
}
