import { dict, str, type Dict } from "axi-site-kit";

/** A tab that the owner pinned to Home, next to For you and Following: a topic of X, a list, or a community. */
export interface Tab {
  kind: "topic" | "list" | "community";
  id: string;
  name: string;
  /** What it is about, when the short name on the tab does not say it. */
  topic: string;
}

export function tabOf(pinned: Dict): Tab {
  if (pinned.__typename === "ListPinnedTimeline") {
    const list = dict(pinned.list);
    return { kind: "list", id: str(list.rest_id), name: str(list.name), topic: "a list" };
  }
  if (pinned.__typename === "CommunityPinnedTimeline") {
    const community = dict(dict(pinned.community_results).result);
    return { kind: "community", id: str(community.rest_id), name: str(community.name), topic: "a community" };
  }
  return { kind: "topic", id: str(pinned.tag) || str(pinned.name), name: str(pinned.tab_label) || str(pinned.name), topic: str(pinned.name) };
}
