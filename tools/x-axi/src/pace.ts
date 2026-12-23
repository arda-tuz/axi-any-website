import { isAxiError, SETTLE_MS } from "axi-site-kit";

/** Waiting only where X makes it necessary: after a fault, and until a change shows. Between two reads there is no pause; X's own limits end a long read. */

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** Before a read that failed for a moment is made again: soon at first, later with more patience. */
export const again = (faults: number): Promise<void> => wait([400, 3000][faults] ?? 3000);

/** The state after a write. X can need a moment until a read shows a change: look again a few times, then the last answer counts. */
export async function settled<T>(read: () => Promise<T>, reached: (now: T) => boolean): Promise<T> {
  for (const ms of SETTLE_MS) {
    const now = await read();
    if (reached(now)) return now;
    await wait(ms);
  }
  return read();
}

/** What to print about a long read that X ended early. */
export const whyStopped = (error: Error & { suggestions?: string[] }): string => [error.message, ...(isAxiError(error) ? (error.suggestions ?? []) : [])].join(". ");
