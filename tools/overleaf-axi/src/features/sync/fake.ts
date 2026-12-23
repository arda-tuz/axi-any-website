import type { Fake } from "axi-site-kit/testing";
import { overleafOf, type Overleaf } from "../../../test/e2e/overleaf.ts";

/** A folder and a project: the site's part of it (the zip, uploads, deleting) is in `overleaf.ts`. */
export default function install(fake: Fake): Overleaf {
  return overleafOf(fake);
}
