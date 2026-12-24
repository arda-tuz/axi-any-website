import type { Fake } from "axi-site-kit/testing";
import { desk, type Desk } from "../block/fake.ts";

/** Suggestions are records only: what the transactions of the page do to them is all there is. */
export default function install(fake: Fake): Desk {
  return desk(fake, "suggest");
}
