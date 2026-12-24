import type { Fake } from "axi-site-kit/testing";
import { shelfOf, type Shelf } from "../page/fake.ts";

/** The trash is part of the same Notion as the pages: what one command deletes is there for the next. */
export default function install(fake: Fake): Shelf {
  return shelfOf(fake);
}
