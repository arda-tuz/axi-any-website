import { isAxiError, type Output } from "axi-site-kit";
import { count } from "./commands.ts";

/** The part of `youtube-axi` without arguments: the number on the bell, which stays as it is. */
export default async function home(): Promise<Output> {
  try {
    return { unseen_notifications: await count() };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { unseen_notifications: `not read: ${error.message}` };
  }
}
