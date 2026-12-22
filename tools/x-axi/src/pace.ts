import { isAxiError } from "axi-site-kit";

/** The speed of this tool: a person who scrolls, and a person who looks again whether a change has arrived. */

export const PAUSE_MS = 700;
/** Between two requests of a long read. */
export const pause = (times = 1): Promise<void> => new Promise((done) => setTimeout(done, PAUSE_MS * times));

const LOOKS = 3;
const LOOK_AGAIN_MS = 2000;
/** The state after a write. X can need a moment until a read shows a change: look three times at most, then the last answer counts. */
export async function settled<T>(read: () => Promise<T>, reached: (now: T) => boolean): Promise<T> {
  for (let looks = 1; ; looks++) {
    const now = await read();
    if (looks === LOOKS || reached(now)) return now;
    await new Promise((done) => setTimeout(done, LOOK_AGAIN_MS));
  }
}

/** What to print about a long read that X ended early. */
export const whyStopped = (error: Error & { suggestions?: string[] }): string => [error.message, ...(isAxiError(error) ? (error.suggestions ?? []) : [])].join(". ");
