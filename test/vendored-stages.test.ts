// The two gate stages that guard the vendored schema can turn red, and turn
// red for the reason they name. A green gate only shows them passing on the
// committed tree, so each is run here, as a subprocess, against a throwaway
// copy of the package that has been changed the way a real defect would
// change it: a vendored byte edited, a file added under vendor/ or removed
// from it, the generated types edited by hand, or the schema changed without
// regenerating.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const schema = "vendor/riddler/presented-answer.schema.json";
const generated = "src/core/elements.generated.ts";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway copy of what the two stages read, with the formatter linked in. */
function copy(): string {
  const root = mkdtempSync(join(tmpdir(), "riddler-react-stages-"));
  made.push(root);
  for (const path of ["scripts", "vendor"]) {
    cpSync(join(packageRoot, path), join(root, path), { recursive: true });
  }
  // The formatter's settings, without the version-control half: the copy is
  // not a git checkout, so there is no ignore file for it to read.
  const settings = JSON.parse(readFileSync(join(packageRoot, "biome.json"), "utf8"));
  settings.vcs = { enabled: false };
  writeFileSync(join(root, "biome.json"), JSON.stringify(settings));
  mkdirSync(join(root, "src", "core"), { recursive: true });
  cpSync(join(packageRoot, generated), join(root, generated));
  symlinkSync(join(packageRoot, "node_modules"), join(root, "node_modules"));
  return root;
}

function run(root: string, script: string, ...args: string[]): { status: number; output: string } {
  const result = spawnSync(process.execPath, [join(root, "scripts", script), ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { status: result.status ?? -1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

function edit(root: string, path: string, from: string, to: string): void {
  const full = join(root, path);
  const text = readFileSync(full, "utf8");
  expect(text).toContain(from);
  writeFileSync(full, text.replace(from, to));
}

describe("vendor:verify", () => {
  it("passes on the committed vendored files", () => {
    const result = run(copy(), "vendor.mjs", "verify");
    expect(result.output).toContain("4 vendored files match vendored.json");
    expect(result.status).toBe(0);
  });

  it("fails when a vendored file's bytes change", () => {
    const root = copy();
    edit(root, schema, '"const": "heading"', '"const": "headline"');
    const result = run(root, "vendor.mjs", "verify");
    expect(result.output).toMatch(
      /presented-answer\.schema\.json \(riddler at v0\.10\.0\) hashes to/,
    );
    expect(result.status).toBe(1);
  });

  it("fails when a vendored file is missing", () => {
    const root = copy();
    rmSync(join(root, "vendor/riddler/finding.schema.json"));
    const result = run(root, "vendor.mjs", "verify");
    expect(result.output).toContain("vendor/riddler/finding.schema.json (riddler) is missing");
    expect(result.status).toBe(1);
  });

  it("fails when vendor/ holds a file no entry names", () => {
    const root = copy();
    writeFileSync(join(root, "vendor/riddler/loan.schema.json"), "{}\n");
    const result = run(root, "vendor.mjs", "verify");
    expect(result.output).toContain(
      "vendor/riddler/loan.schema.json is in vendor/ but no entry in vendored.json names it",
    );
    expect(result.status).toBe(1);
  });
});

describe("elements:check", () => {
  it("passes on the committed types", () => {
    const result = run(copy(), "generate-element-types.mjs", "--check");
    expect(result.output).toContain(`${generated} matches ${schema}`);
    expect(result.status).toBe(0);
  });

  it("fails when the vendored schema changes and the types are not regenerated", () => {
    const root = copy();
    edit(root, schema, "let the visitor filter the options", "let the visitor search the options");
    const result = run(root, "generate-element-types.mjs", "--check");
    expect(result.output).toContain(`${generated} differs from what ${schema} generates`);
    expect(result.output).toMatch(/generated: .*let the visitor search the options/);
    expect(result.status).toBe(1);
  });

  it("fails when the generated types are edited by hand", () => {
    const root = copy();
    edit(root, generated, "      outcome: string;", "      outcome?: string;");
    const result = run(root, "generate-element-types.mjs", "--check");
    expect(result.output).toMatch(/committed: +outcome\?: string;/);
    expect(result.status).toBe(1);
  });

  it("writes the file the check accepts", () => {
    const root = copy();
    edit(root, generated, "      outcome: string;", "      outcome?: string;");
    expect(run(root, "generate-element-types.mjs").status).toBe(0);
    expect(readFileSync(join(root, generated), "utf8")).toBe(
      readFileSync(join(packageRoot, generated), "utf8"),
    );
    expect(run(root, "generate-element-types.mjs", "--check").status).toBe(0);
  });
});
