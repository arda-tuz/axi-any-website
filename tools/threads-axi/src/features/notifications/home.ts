import { isAxiError, type Output } from "axi-site-kit";
import { count } from "./commands.ts";

/** The part of `threads-axi` without arguments: how much is new. */
export default async function home(): Promise<Output> {
  try {
    return { new_notifications: await count() };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { new_notifications: `not read: ${error.message}` };
  }
}
