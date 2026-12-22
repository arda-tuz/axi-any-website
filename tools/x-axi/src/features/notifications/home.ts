import { isAxiError, type Output } from "axi-site-kit";
import { badge } from "./commands.ts";

/** The part of `x-axi` without arguments: the numbers in the side bar. They stay as they are. */
export default async function home(): Promise<Output> {
  try {
    const { notifications, chat } = await badge();
    return { unread_notifications: notifications, unread_chats: chat, help: [`Run \`x-axi notifications${notifications ? " --new" : ""}\` for the notifications, \`x-axi messages\` for the conversations`] };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { unread_notifications: `not read: ${error.message}` };
  }
}
