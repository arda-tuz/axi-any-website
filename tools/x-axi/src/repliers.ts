import { dict, str, usage, type Dict } from "axi-site-kit";

/** Who can reply to a post: the words of this tool, X's name for each, the words of X's menu, and how a post says it. */
interface Repliers {
  /** X's name in `conversation_control`; "" stands for everyone: then a post holds none. */
  policy: string;
  menu: string;
  said: string;
}
export const REPLIERS: Record<string, Repliers> = {
  everyone: { policy: "", menu: "Everyone", said: "everyone" },
  verified: { policy: "Verified", menu: "Verified accounts", said: "only verified accounts" },
  following: { policy: "Community", menu: "Accounts you follow", said: "only accounts the author follows" },
  network: { policy: "MyNetwork", menu: "Accounts you follow & who they follow", said: "only accounts the author follows, and those they follow" },
  mentioned: { policy: "ByInvitation", menu: "Only accounts you mention", said: "only accounts the author mentions" },
  subscribers: { policy: "Subscribers", menu: "Subscribers", said: "only subscribers of the author" },
};
export const WHO = Object.keys(REPLIERS);
export const WHO_NOTE = `${WHO.slice(0, -1).join(", ")} or ${WHO.at(-1)}. \`following\`: accounts you follow; \`network\`: they and the accounts they follow; \`mentioned\`: only those the post mentions. Whom the post mentions can always reply`;

export const repliersNamed = (word: string): Repliers & { word: string } => {
  const found = REPLIERS[word];
  return found ? { word, ...found } : usage(`'${word}' is not one of ${WHO.join(", ")}`);
};
const policyOf = (post: Dict): string => str(dict(dict(post.details).conversation_control).policy);
/** The word for what holds now; X's own name where this tool has none (countries). */
export function repliersOf(post: Dict): string {
  const policy = policyOf(post);
  return WHO.find((word) => REPLIERS[word]?.policy === policy) ?? policy;
}
/** In a sentence, or nothing when everyone can reply. */
export const whoCanReply = (post: Dict): string => (policyOf(post) ? (REPLIERS[repliersOf(post)]?.said ?? policyOf(post)) : "");
