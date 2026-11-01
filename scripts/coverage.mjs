// Builds src and tests with tsc (source maps on) and runs the test suite under Node's native coverage,
// so V8 reports the real TypeScript lines. Writes coverage/lcov.info.
// With --no-coverage it only runs the suite (used by `npm test`).
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const out = ".coverage-build";

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync("coverage", { recursive: true });
run("npx", ["tsc", "-p", "tsconfig.test.json"]);
run("node", ["scripts/resolve-path-aliases.mjs", out]);
cpSync("src/database/migrations", `${out}/src/database/migrations`, { recursive: true });
cpSync("src/dashboard/views", `${out}/src/dashboard/views`, { recursive: true });
const withCoverage = !process.argv.includes("--no-coverage");
const coverageArgs = [
  "--experimental-test-coverage",
  "--test-coverage-exclude=**/tests/**",
  "--test-reporter=lcov",
  "--test-reporter-destination=coverage/lcov.info",
  "--test-reporter=spec",
  "--test-reporter-destination=stdout",
];
run("node", ["--enable-source-maps", "--test", ...(withCoverage ? coverageArgs : []), `${out}/tests/*.test.js`]);
