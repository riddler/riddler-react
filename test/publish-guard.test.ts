// What the package ships, and the publish guard's checks of a build, without a
// pack. No packaging tool runs here: a pack, a dry run included, is not
// something this repository's sessions run. The guard runs end to end where the
// tarball is packed: in CI's gate job and in the release workflow's.
//
// Two halves. The first reads package.json's `files` list against the tree:
// every entry is a literal path, the list is the five the package ships, and
// nothing under `test/` or `vendor/` is reachable through them - no entry
// names either, no link inside a shipped directory leads out of it, and no
// shipped file is a copy of a vendored schema or a test fixture.
//
// The second runs the guard's own checks (`scripts/lib/publish-checks.mjs`,
// the module `scripts/publish-guard.mjs` calls) against throwaway packages
// built by hand from this package's manifest. The one thing replaced is the
// packaging tool's answer to "what would the tarball contain": the child
// process the checks spawn for it is stubbed, and answers what the manifest's
// literal `files` entries hold. That stand-in is only sound because the first
// half pins every entry to a literal path; the checks themselves, and the
// command they ask the tool, are the guard's own.

import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spawned = vi.hoisted(() => ({
  calls: [] as { command: string; args: readonly string[]; cwd: string }[],
  // When set, the packaging tool's answer in place of the listing.
  answer: null as { status: number; stdout: string; stderr: string } | null,
}));

vi.mock("node:child_process", () => ({
  spawnSync: (command: string, args: readonly string[], options: { cwd: string }) => {
    spawned.calls.push({ command, args, cwd: options.cwd });
    if (command !== "npm" || args[0] !== "pack") {
      return { status: 1, stdout: "", stderr: `not stubbed: ${command} ${args.join(" ")}` };
    }
    if (spawned.answer !== null) return spawned.answer;
    const files = [...literalListing(options.cwd)].map((path) => ({ path }));
    return { status: 0, stdout: JSON.stringify([{ files }]), stderr: "" };
  },
}));

// The stub reaches the guard's module because vitest transforms project files
// under the root; "ask the packaging tool ..." below is the test that fails if
// it ever stops doing so, since the calls it reads would then be empty.
const { checkBuildOutput } = await import("../scripts/lib/publish-checks.mjs");

const repo = fileURLToPath(new URL("../", import.meta.url));

interface Manifest {
  files?: string[];
  main?: string;
  types?: string;
  exports?: unknown;
}

const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as Manifest;

/** Every file under `dir`, links included as themselves, never followed. */
function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = lstatSync(full);
    if (stat.isDirectory()) {
      found.push(...walk(full));
    } else {
      found.push(full);
    }
  }
  return found;
}

const packagePath = (root: string, path: string): string =>
  relative(root, path).split(sep).join("/");

/**
 * What a manifest whose `files` entries are all literal paths ships from
 * `root`: package.json, and every file under each entry that exists.
 */
function literalListing(root: string): Set<string> {
  const listed = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Manifest).files;
  const shipped = new Set(["package.json"]);
  for (const entry of listed ?? []) {
    const full = join(root, entry);
    if (!existsSync(full)) continue;
    const paths = lstatSync(full).isDirectory() ? walk(full) : [full];
    for (const path of paths) shipped.add(packagePath(root, path));
  }
  return shipped;
}

const sha256 = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

describe("what the package ships", () => {
  const files = manifest.files ?? [];

  it("is the five entries package.json's files list names, each a literal path", () => {
    expect([...files].sort()).toEqual(["CHANGELOG.md", "LICENSE", "README.md", "dist", "src"]);
    for (const entry of files) {
      expect(entry, entry).toMatch(/^(?!\.\.?$)[A-Za-z0-9._-]+$/);
    }
  });

  // Sabotage: adding "vendor" (or "test") to package.json's files list turns
  // this red.
  it("names nothing under test or vendor", () => {
    const reaching = files.filter((entry) => /^(\.\/)?(test|vendor)(\/|$)/.test(entry));
    expect(reaching).toEqual([]);
  });

  // Sabotage: a symbolic link under src, or a copy of a vendored schema under
  // src, turns this red.
  it("holds no symbolic link, no ignore file and no copy of a vendored or test file", () => {
    const excluded = new Map<string, string>();
    for (const dir of ["vendor", "test"]) {
      for (const path of walk(join(repo, dir))) {
        if (lstatSync(path).isFile() && lstatSync(path).size > 0)
          excluded.set(sha256(path), packagePath(repo, path));
      }
    }
    const problems: string[] = [];
    for (const entry of files) {
      const full = join(repo, entry);
      if (!existsSync(full)) continue;
      const paths = lstatSync(full).isDirectory() ? walk(full) : [full];
      for (const path of paths) {
        const name = packagePath(repo, path);
        if (lstatSync(path).isSymbolicLink()) {
          problems.push(`${name} is a link to ${packagePath(repo, realpathSync(path))}`);
          continue;
        }
        // The listing the guard is checked against below walks each entry
        // whole, which an ignore file inside it would make untrue.
        if (/^\.(npm|git)ignore$/.test(basename(path))) problems.push(`${name} is an ignore file`);
        if (lstatSync(path).size === 0) continue;
        const copy = excluded.get(sha256(path));
        if (copy !== undefined) problems.push(`${name} is a copy of ${copy}`);
      }
    }
    expect(problems).toEqual([]);
  });
});

const made: string[] = [];

beforeEach(() => {
  spawned.calls.length = 0;
  spawned.answer = null;
});

afterEach(() => {
  for (const dir of made.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Every file path a manifest's entry points name, as the guard reads them. */
function entryPoints(node: unknown, found: Set<string>): Set<string> {
  if (typeof node === "string") {
    found.add(node);
  } else if (node && typeof node === "object") {
    for (const value of Object.values(node)) entryPoints(value, found);
  }
  return found;
}

const MAP = JSON.stringify({ version: 3, sources: ["../src/index.ts"], mappings: "AAAA" });

/**
 * A built package carrying this package's manifest (with `edit` applied):
 * every file its entry points name, a map beside each JavaScript one naming
 * the source, and that source; `overrides` replaces or adds files, and a
 * `null` override leaves a file out.
 */
function builtPackage(
  edit: (manifest: Manifest) => Manifest = (same) => same,
  overrides: Readonly<Record<string, string | null>> = {},
): string {
  const root = mkdtempSync(join(tmpdir(), "riddler-react-publish-guard-"));
  made.push(root);
  const own = edit(structuredClone(manifest));
  const tree: Record<string, string | null> = {
    "package.json": `${JSON.stringify(own)}\n`,
    "src/index.ts": "export const value = 1;\n",
    LICENSE: "MIT\n",
    "README.md": "# fixture\n",
    "CHANGELOG.md": "# Changelog\n",
  };
  const named = entryPoints(
    own.exports,
    new Set([own.main, own.types].filter(Boolean) as string[]),
  );
  for (const entry of named) {
    const path = entry.replace(/^\.\//, "");
    tree[path] = "export const value = 1;\n";
    if (/\.c?js$/.test(path)) tree[`${path}.map`] = MAP;
  }
  Object.assign(tree, overrides);
  for (const [path, text] of Object.entries(tree)) {
    if (text === null) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, "utf8");
  }
  return root;
}

function failed(root: string): string[] {
  const { checks, stop } = checkBuildOutput(root);
  expect(stop).toBeNull();
  return checks.filter((check) => !check.ok).map((check) => check.label);
}

describe("the publish guard's checks of a build of this manifest", () => {
  it("pass a build of every entry point with maps naming a shipped source", () => {
    const root = builtPackage();
    const { checks, stop } = checkBuildOutput(root);
    expect(stop).toBeNull();
    expect(checks.filter((check) => !check.ok)).toEqual([]);
    for (const entry of entryPoints(manifest.exports, new Set())) {
      expect(checks.map((check) => check.label)).toContain(`${entry} is shipped`);
    }
  });

  it("ask the packaging tool for the listing as a dry run that runs no script, and nothing else", () => {
    checkBuildOutput(builtPackage());
    expect(spawned.calls.map(({ command, args }) => [command, ...args])).toEqual([
      ["npm", "pack", "--dry-run", "--json", "--ignore-scripts"],
    ]);
  });

  // Sabotage: reading every map as carrying no embedded source in
  // scripts/lib/publish-checks.mjs turns this red.
  it("refuse a map that carries its source text", () => {
    const embedded = JSON.stringify({
      version: 3,
      sources: ["../src/index.ts"],
      sourcesContent: [null, "export const value = 1;\n"],
      mappings: "AAAA",
    });
    expect(failed(builtPackage(undefined, { "dist/core.js.map": embedded }))).toEqual([
      "dist/core.js.map carries no embedded source",
    ]);
  });

  it("pass a map whose sourcesContent holds only nulls", () => {
    const nulls = JSON.stringify({
      version: 3,
      sources: ["../src/index.ts"],
      sourcesContent: [null],
      mappings: "AAAA",
    });
    expect(failed(builtPackage(undefined, { "dist/core.js.map": nulls }))).toEqual([]);
  });

  it("refuse a map whose source lies outside the package", () => {
    const outside = JSON.stringify({ version: 3, sources: ["../../outside.ts"], mappings: "AAAA" });
    expect(failed(builtPackage(undefined, { "dist/core.js.map": outside }))).toEqual([
      "the maps' source ../outside.ts is inside the package",
    ]);
  });

  it("stop when the packaging tool fails or answers no listing", () => {
    const answers = [
      [
        { status: 1, stdout: "", stderr: "refused" },
        /npm pack --dry-run failed \(exit 1\): refused/,
      ],
      [{ status: 0, stdout: "not json", stderr: "" }, /answered something other than JSON/],
      [{ status: 0, stdout: "[{}]", stderr: "" }, /answered no file list/],
    ] as const;
    for (const [answer, stop] of answers) {
      spawned.answer = answer;
      expect(checkBuildOutput(builtPackage()).stop).toMatch(stop);
    }
  });

  it("stop when the build emitted no maps", () => {
    const root = builtPackage();
    for (const path of walk(join(root, "dist"))) {
      if (path.endsWith(".map")) rmSync(path);
    }
    expect(checkBuildOutput(root)).toEqual({
      checks: [],
      stop: "the build emitted no maps, so the map check has nothing to read",
    });
  });

  // Sabotage: answering `true` for a map source's shipped check turns this red.
  it("refuse a files list that stops shipping the source the maps name", () => {
    const withoutSource = builtPackage((own) => ({
      ...own,
      files: (own.files ?? []).filter((entry) => entry !== "src"),
    }));
    expect(failed(withoutSource)).toEqual([
      "src/index.ts is shipped, so the maps that name it resolve",
    ]);
  });

  // Sabotage: answering `true` for an entry point's shipped check turns this red.
  it("refuse a build missing a file an entry point names", () => {
    expect(failed(builtPackage(undefined, { "dist/native.d.cts": null }))).toEqual([
      "./dist/native.d.cts exists in the output",
      "./dist/native.d.cts is shipped",
    ]);
  });

  it("stop when the build wrote no output directory", () => {
    const broken = builtPackage();
    rmSync(join(broken, "dist"), { recursive: true, force: true });
    expect(checkBuildOutput(broken)).toEqual({
      checks: [],
      stop: "the build wrote no output directory",
    });
  });
});
