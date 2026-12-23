// Build the package: compile src/ to dist/, make the bin executable, and take a copy of the kit's
// docs (the fixture format, the output vocabulary) so that they travel with the version they describe.
// Each folder is made next to its place and then put there, so that a process that reads the package meanwhile finds it whole.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, renameSync, rmSync } from "node:fs";

const put = (dir, make) => {
  const [fresh, old] = [`.${dir}-new-${process.pid}`, `.${dir}-old-${process.pid}`];
  try {
    make(fresh);
    if (existsSync(dir)) renameSync(dir, old);
    renameSync(fresh, dir);
  } finally {
    for (const left of [fresh, old]) rmSync(left, { recursive: true, force: true });
  }
};
put("dist", (dir) => {
  execFileSync("tsc", ["-p", "tsconfig.json", "--outDir", dir], { stdio: "inherit" });
  chmodSync(`${dir}/bin/site-kit.js`, 0o755);
});
put("docs", (dir) => cpSync("../../docs", dir, { recursive: true }));
