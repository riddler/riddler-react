import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

// The question hook's tests on another React than the installed one, whose
// directory `REACT_DIR` names: a folder whose `node_modules` holds `react`
// and `react-dom` at one version. CI runs them on the oldest React
// package.json's peer range admits (`.github/workflows/ci.yml`). Nothing
// installed is changed: `react` and `react-dom` resolve to that folder, for
// react-native-web too, which is inlined so that the aliases reach it.
//
// The rest of the suite is written against the installed React and its test
// library, and runs on that one alone (vitest.config.ts).
const dir = process.env.REACT_DIR;
if (!dir) throw new Error("REACT_DIR names no folder holding react and react-dom");
const modules = join(dir, "node_modules");
const { version } = JSON.parse(readFileSync(join(modules, "react", "package.json"), "utf8")) as {
  version: string;
};

export default defineConfig({
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: "react-native-web/dist/index.js" },
      { find: /^(react|react-dom)$/, replacement: join(modules, "$1", "index.js") },
      { find: /^(react|react-dom)\/([\w-]+)$/, replacement: join(modules, "$1", "$2.js") },
    ],
  },
  test: {
    include: ["test/question.test.ts", "test/native-question.test.ts"],
    env: { EXPECTED_REACT: version },
    server: { deps: { inline: [/react-native-web/] } },
  },
});
