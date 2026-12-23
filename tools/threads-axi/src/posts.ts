import { dict, type Command, type Dict, type Parsed } from "axi-site-kit";
import { nextOf, nodes, OPEN_POST, POST_COLUMNS, postRow, textOf, threadPosts, threadRows, who, type Row } from "./format.ts";
import { defineList, type Listed, type ListSpec } from "./listing.ts";
import { look, LOOK, wantsLook } from "./look.ts";

/** A list of posts that Threads gives as a connection of threads: what all of them share. */
export interface PostList extends Omit<Listed, "rows" | "next" | "open"> {
  /** Where the connection stands in the answer. */
  from: (answer: Dict) => unknown;
  /** Rows of another making than one row for each post of each thread. */
  rowsOf?: (connection: unknown, full: boolean) => Array<Row | undefined>;
  /** Only posts whose author and text pass. */
  only?: (words: string) => boolean;
}
export function definePosts(spec: Omit<ListSpec, "name" | "noun" | "columns"> & Partial<Pick<ListSpec, "name" | "noun" | "columns">>, plan: (parsed: Parsed, full: boolean) => Promise<PostList>): Command {
  return defineList({ name: "posts", noun: "post", columns: POST_COLUMNS, ...spec, flags: [...(spec.flags ?? []), LOOK] }, async (parsed, full) => {
    const { from, rowsOf, only, ...listed } = await plan(parsed, full);
    const seen: Dict[] = [];
    const passed = new Set<unknown>();
    return {
      ...listed,
      open: OPEN_POST,
      rows: (answer) => {
        const connection = from(answer);
        if (wantsLook(parsed)) seen.push(...nodes(connection).flatMap(threadPosts));
        if (rowsOf) return rowsOf(connection, full);
        if (only) for (const post of nodes(connection).flatMap(threadPosts)) if (only(`${who(dict(post.user))} ${textOf(post)}`)) passed.add(postRow(post).id);
        return threadRows(connection, full);
      },
      ...(only ? { keep: (row: Row) => passed.has(row.id) } : {}),
      next: (answer) => nextOf(from(answer)),
      ...(wantsLook(parsed) ? { after: async (rows: Row[]) => look(seen.filter((post) => rows.some((row) => row.id === postRow(post).id)), { atMost: 4 }) } : {}),
    };
  });
}
