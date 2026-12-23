import { isAxiError, type Output } from "axi-site-kit";
import { unreadNow } from "./commands.ts";

/** The part of `threads-axi` without arguments: how many conversations are unread. */
export default async function home(): Promise<Output> {
  try {
    return { unread_conversations: await unreadNow() };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { unread_conversations: `not read: ${error.message}` };
  }
}
