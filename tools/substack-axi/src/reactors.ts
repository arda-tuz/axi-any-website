import { dict, str, type Dict } from "axi-site-kit";
import { personKey, pubKey, who, type Row } from "./format.ts";

/** Somebody in a list of who liked or restacked something. */
export function reactorRow(person: Dict): Row {
  const publication = dict(person.primary_publication ?? person.primaryPublication);
  return {
    id: personKey(person),
    name: str(person.name, "-"),
    writes: publication.id ? `${pubKey(publication)} "${str(publication.name)}"` : "-",
    you: [person.is_following || person.isFollowing ? "follow" : "", person.is_subscribed || person.isSubscribed ? "subscribe" : ""].filter(Boolean).join(", ") || "-",
  };
}
/** Somebody who restacked without words, among the notes of those who wrote some. */
export const restackerRow = (person: Dict): Row => ({ id: personKey(person), by: who(person), at: "-", text: "(no words of their own)", likes: "-", replies: "-" });
