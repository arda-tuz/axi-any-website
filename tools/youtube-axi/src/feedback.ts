import { dict, dicts, type State, type WritePlan } from "axi-site-kit";

/** The part that every change by a menu's token shares: what is sent, and what YouTube's answer says about it. */
export const byToken = (operation: string, tokens: string[], sets: State): Pick<WritePlan, "operation" | "input" | "sets" | "after"> => ({
  operation,
  input: { body: { feedbackTokens: tokens, isFeedbackTokenUnencrypted: false, shouldMerge: false } },
  sets,
  // YouTube says for each token whether it took it, and shows the state itself nowhere.
  after: (answer) => (dicts(dict(answer).feedbackResponses).every((one) => one.isProcessed === true) ? sets : Object.fromEntries(Object.keys(sets).map((key) => [key, "YouTube did not take it"]))),
});
