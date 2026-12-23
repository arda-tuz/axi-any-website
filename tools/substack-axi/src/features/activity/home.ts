import { isAxiError, num, type Output } from "axi-site-kit";
import { unreadNumbers } from "./commands.ts";

/** The part of `substack-axi` without arguments: how much is new. */
export default async function home(): Promise<Output> {
  try {
    const { activity, messages } = await unreadNumbers();
    return { new: { activity, messages: num(messages.unreadCount), chats: num(messages.pubChatUnreadCount), requests: num(messages.pendingInviteCount) } };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { new: `not read: ${error.message}` };
  }
}
