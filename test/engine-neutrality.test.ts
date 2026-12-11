// The engine-neutrality stage claims two things about itself: that a doc
// comment in shipped source can state every rule without tripping the check,
// and that every rule catches what it says it catches. Both are claims about
// regular expressions, so this suite executes them rather than describing
// them. Each rule carries the sentence that documents it and a line that
// violates it, right beside the pattern; `--rules` hands that table over, and
// the tests below run the REAL check - the same file the gate runs, as a
// subprocess - against both.
//
// The second half holds the folder scoping: the two binding folders are
// admitted what they are written against and nothing else is, and the whole of
// `src/` is scanned, not only the directories the build entries sit in.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const checker = fileURLToPath(new URL("../scripts/engine-neutrality.mjs", import.meta.url));

interface Rule {
  readonly id: string;
  readonly documentedBy: string;
  readonly violation: string;
}

function runChecker(args: readonly string[]): { status: number; output: string } {
  const result = spawnSync(process.execPath, [checker, ...args], { encoding: "utf8" });
  return { status: result.status ?? -1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway directory holding the given files, each path relative to it. */
function tree(files: Readonly<Record<string, string>>): string {
  const dir = mkdtempSync(join(tmpdir(), "engine-neutrality-"));
  made.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text, "utf8");
  }
  return dir;
}

/** The rule ids a run reported, one per finding. */
function firedRules(output: string): string[] {
  return [...output.matchAll(/^\S+:\d+:\d+: ([\w-]+)$/gm)].map((match) => match[1] ?? "");
}

const rulesRun = runChecker(["--rules"]);
const rules: readonly Rule[] = JSON.parse(rulesRun.output) as Rule[];

describe("the engine-neutrality rule table", () => {
  // Sabotage: dropping `documentedBy` or `violation` from any rule in
  // scripts/engine-neutrality.mjs turns this red.
  it("gives every rule a documenting sentence and a violation", () => {
    expect(rulesRun.status).toBe(0);
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      expect(rule.documentedBy.length, `${rule.id} documentedBy`).toBeGreaterThan(0);
      expect(rule.violation.length, `${rule.id} violation`).toBeGreaterThan(0);
    }
  });
});

describe("a doc comment may state the rules without tripping them", () => {
  // Sabotage: rewording any `documentedBy` sentence so that it names a
  // construct directly, with its anchor, turns that rule's case red.
  it.each(rules.map((rule) => [rule.id, rule.documentedBy] as const))(
    "%s: its documenting sentence is clean as a comment",
    (id, documentedBy) => {
      const { status, output } = runChecker([tree({ "fixture.ts": `// ${documentedBy}\n` })]);
      expect(output, `${id} documenting sentence fired the check`).toContain("clean");
      expect(status).toBe(0);
    },
  );

  // Sabotage: the whole-comment version of the case above; two sentences that
  // only collide with each other turn it red.
  it("every documenting sentence together, as one comment block, is clean", () => {
    const block = rules.map((rule) => `// ${rule.documentedBy}`).join("\n");
    const { status, output } = runChecker([tree({ "fixture.ts": `${block}\n` })]);
    expect(output).toContain("clean");
    expect(status).toBe(0);
  });
});

describe("every rule catches its violation", () => {
  // Sabotage: loosening any pattern in scripts/engine-neutrality.mjs until it
  // misses its own `violation` line turns that rule's case red.
  it.each(rules.map((rule) => [rule.id, rule.violation] as const))(
    "%s: its violation fires that rule",
    (id, violation) => {
      const { status, output } = runChecker([tree({ "fixture.ts": `${violation}\n` })]);
      expect(status).toBe(1);
      expect(firedRules(output)).toContain(id);
    },
  );
});

describe("the two binding folders", () => {
  /** Scan a `src` directory holding one file at `path`; the manifest is this repository's. */
  function scan(path: string, line: string): { status: number; rules: string[] } {
    const root = tree({ [path]: `${line}\n`, "core/index.ts": "export {};\n" });
    const { status, output } = runChecker([root]);
    return { status, rules: firedRules(output) };
  }

  // Sabotage: admitting `react` in the package-import rule for every folder
  // turns the first case red.
  it("refuses react and react-native outside the binding folders", () => {
    expect(scan("core/view.ts", 'import { useState } from "react";').rules).toEqual([
      "package-import",
    ]);
    expect(scan("shared.ts", 'import { View } from "react-native";').rules).toEqual([
      "package-import",
    ]);
  });

  // Sabotage: dropping the DOM rules from every folder instead of only the
  // React DOM binding turns the second and third cases red.
  it("refuses a DOM global outside the React DOM binding", () => {
    expect(scan("core/view.ts", "const w = window.innerWidth;").rules).toEqual(["dom-global"]);
    expect(scan("native/view.ts", "const w = window.innerWidth;").rules).toEqual(["dom-global"]);
    expect(scan("react/view.ts", "const w = window.innerWidth;")).toEqual({ status: 0, rules: [] });
  });

  // Sabotage: admitting every peer in both bindings turns the cross cases red.
  it("admits each binding only the peers it is written against", () => {
    expect(scan("react/view.ts", 'import { useState } from "react";').status).toBe(0);
    expect(scan("native/view.ts", 'import { useState } from "react";').status).toBe(0);
    expect(scan("native/view.ts", 'import { View } from "react-native";').status).toBe(0);
    expect(scan("react/view.ts", 'import { View } from "react-native";').rules).toEqual([
      "package-import",
    ]);
  });

  // Sabotage: admitting the React Native or React DOM peers in the shared
  // React folder, or dropping the DOM rules there, turns this red; dropping
  // the folder from the table turns the first case red.
  it("admits the folder both bindings share react and nothing the DOM or React Native defines", () => {
    expect(scan("hooks/use.ts", 'import { useState } from "react";')).toEqual({
      status: 0,
      rules: [],
    });
    expect(scan("hooks/use.ts", 'import { View } from "react-native";').rules).toEqual([
      "package-import",
    ]);
    expect(scan("hooks/use.ts", 'import { createRoot } from "react-dom/client";').rules).toEqual([
      "package-import",
    ]);
    expect(scan("hooks/use.ts", "const w = window.innerWidth;").rules).toEqual(["dom-global"]);
    expect(scan("hooks/use.ts", 'import { readFileSync } from "node:fs";').rules).toContain(
      "node-builtin-import",
    );
  });

  // Sabotage: exempting the binding folders from the Node rules turns this red.
  it("refuses a Node built-in in a binding folder as well", () => {
    expect(scan("react/view.ts", 'import { readFileSync } from "node:fs";').rules).toContain(
      "node-builtin-import",
    );
    expect(scan("native/view.ts", "const home = process.env.HOME;").rules).toContain("node-global");
  });

  // Sabotage: exempting the binding folders from the dynamic-code rules turns
  // this red.
  it("refuses eval and the Function constructor in a binding folder as well", () => {
    expect(scan("react/view.ts", 'const a = eval("1");').rules).toContain("dynamic-code-eval");
    expect(scan("native/view.ts", 'const a = new Function("return 1");').rules).toContain(
      "dynamic-code-function",
    );
  });
});

describe("the scanned set", () => {
  const project = (files: Readonly<Record<string, string>>): string =>
    tree({
      "package.json": '{ "type": "module", "peerDependencies": { "react": ">=18" } }\n',
      "tsup.config.ts":
        'export default { entry: { index: "src/react/index.ts", core: "src/core/index.ts" } };\n',
      "src/react/index.ts": "export {};\n",
      "src/core/index.ts": "export {};\n",
      ...files,
    });

  // Sabotage: scanning only the directories the build entries sit in, as the
  // entry-derived roots alone would, turns this red: `src/shared.ts` is in
  // neither.
  it("scans every file under src, not only the entry folders", () => {
    const root = project({ "src/shared.ts": 'import { useState } from "react";\n' });
    const { status, output } = runChecker(["--config", join(root, "tsup.config.ts")]);
    expect(status).toBe(1);
    expect(firedRules(output)).toEqual(["package-import"]);
    expect(output).toContain("src/shared.ts:1");
  });

  // Sabotage: reading the admitted peers from anywhere but the manifest, so
  // that a peer the manifest does not list is still admitted, turns this red.
  it("admits a binding only the peers the manifest lists", () => {
    const root = project({ "src/react/view.ts": 'import { View } from "react-native";\n' });
    const { status, output } = runChecker(["--config", join(root, "tsup.config.ts")]);
    expect(status).toBe(1);
    expect(firedRules(output)).toEqual(["package-import"]);
  });

  // Sabotage: a scan that reports clean over a tree it never read turns this
  // red.
  it("is clean over a clean project", () => {
    const root = project({ "src/react/view.ts": 'import { useState } from "react";\n' });
    const { status, output } = runChecker(["--config", join(root, "tsup.config.ts")]);
    expect(output).toContain("clean");
    expect(status).toBe(0);
  });
});

describe("what the Hermes VM lacks", () => {
  /** The rules a one-line `src/core` file fires. */
  function fired(line: string): string[] {
    const { output } = runChecker([tree({ "core/check.ts": `${line}\n` })]);
    return firedRules(output);
  }

  /** True when a one-line `src/core` file is reported clean: a crash is not clean. */
  function clean(line: string): boolean {
    const { status, output } = runChecker([tree({ "core/check.ts": `${line}\n` })]);
    return status === 0 && output.includes("clean");
  }

  // Sabotage: widening the named-group rule's anchor to every `(?<` turns
  // this red. The VM runs a lookbehind, positive and negative, so neither is
  // refused.
  it("leaves a lookbehind alone, the VM runs one", () => {
    expect(clean("const a = /(?<=$)d+/.exec(text);")).toBe(true);
    expect(clean("const a = /(?<!$)d+/.exec(text);")).toBe(true);
  });

  // Sabotage: dropping either alternative of the named-group rule turns the
  // matching case red.
  it("refuses a named group in a literal and in the constructor's text, and a named back-reference", () => {
    expect(fired("const a = /(?<year>\\d{4})/;")).toEqual(["regexp-named-group"]);
    expect(fired('const a = new RegExp("(?<year>\\\\d{4})");')).toEqual(["regexp-named-group"]);
    expect(fired("const a = /(a)\\k<one>/;")).toEqual(["regexp-named-group"]);
  });

  // Sabotage: narrowing the property-escape rule to the lower-case form
  // turns this red.
  it("refuses a Unicode property escape, either case", () => {
    expect(fired("const a = /\\P{L}/u;")).toEqual(["regexp-unicode-property"]);
    expect(fired('const a = new RegExp("\\\\p{Lu}", "u");')).toEqual(["regexp-unicode-property"]);
  });

  // Sabotage: reading only the first flag of the constructor's flags turns
  // the second case red; refusing every flags argument turns the third red;
  // letting the call's text run past the end of its statement turns the
  // fourth red.
  it("refuses the match-indices and set-notation flags handed to the constructor", () => {
    expect(fired('const a = new RegExp("a", "v");')).toEqual(["regexp-flag"]);
    expect(fired('const a = new RegExp("a", "gd");')).toEqual(["regexp-flag"]);
    expect(clean('const a = new RegExp("a", "gimsuy");')).toBe(true);
    expect(clean('const a = new RegExp("a", "g"); log("x", "d");')).toBe(true);
  });

  // Sabotage: dropping any alternative of the locale rule turns the matching
  // case red; the plain code-unit comparison stays quiet.
  it("refuses locale data in each shape, and leaves a code-unit comparison alone", () => {
    expect(fired("const f = new Intl.DateTimeFormat();")).toEqual(["locale-sensitive"]);
    expect(fired('const f = globalThis.Intl["NumberFormat"];')).toEqual(["locale-sensitive"]);
    expect(fired("const s = when.toLocaleDateString();")).toEqual(["locale-sensitive"]);
    expect(fired('const s = name.toLocaleUpperCase("tr");')).toEqual(["locale-sensitive"]);
    expect(fired("const s = a.localeCompare(b);")).toEqual(["locale-sensitive"]);
    expect(fired('const has = typeof Intl !== "undefined";')).toEqual(["locale-sensitive"]);
    expect(fired("const I = Intl;")).toEqual(["locale-sensitive"]);
    expect(clean("const s = a < b ? -1 : 1;")).toBe(true);
  });

  // Sabotage: exempting the binding folders from these rules turns this red.
  it("refuses them in a binding folder as well", () => {
    const { output } = runChecker([
      tree({ "native/view.ts": "const s = when.toLocaleTimeString();\n" }),
    ]);
    expect(firedRules(output)).toEqual(["locale-sensitive"]);
  });
});
