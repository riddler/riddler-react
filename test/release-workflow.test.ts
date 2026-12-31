// Which job of which workflow can ask for the identity npm trusts, read from
// the workflow files' text.
//
// No YAML parser is a declared dependency here, so the files are read by a
// narrow rule, and a file that steps outside it fails rather than being read
// loosely:
//
//   - a line whose first character after its indentation is `#` is a comment
//     and is dropped; every other line counts, `run` text included;
//   - a job is a line of two spaces, a name and a colon, under `jobs:`, and
//     runs to the next one;
//   - a `permissions:` line stands alone, and the more-indented lines under
//     it are its entries. An inline value (`write-all`, a flow mapping) is
//     refused, and so is any mention of id-token that is not such an entry.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dir = fileURLToPath(new URL("../.github/workflows/", import.meta.url));

interface Workflow {
  readonly lines: string[];
  readonly head: string[];
  readonly jobs: Map<string, string[]>;
}

function read(text: string): Workflow {
  const lines = text.split("\n").filter((line) => line.trim() !== "" && !/^\s*#/.test(line));
  const start = lines.indexOf("jobs:");
  expect(start).toBeGreaterThan(-1);
  const jobs = new Map<string, string[]>();
  let current: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const name = /^ {2}([A-Za-z0-9_-]+):$/.exec(line)?.[1];
    if (name !== undefined) {
      current = [];
      jobs.set(name, current);
    } else {
      expect(line, "a line under jobs: that no job holds").toMatch(/^ {4}/);
      current.push(line);
    }
  }
  return { lines, head: lines.slice(0, start), jobs };
}

/** The entries of each `permissions:` block in `lines`, in order. */
function permissions(lines: readonly string[]): string[][] {
  const blocks: string[][] = [];
  lines.forEach((line, at) => {
    if (!/permissions/.test(line)) return;
    const indent = /^( *)permissions:$/.exec(line)?.[1];
    expect(indent, `not a plain permissions block: ${line}`).toBeDefined();
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((next) => !next.startsWith(`${indent} `));
    blocks.push(rest.slice(0, end === -1 ? undefined : end).map((entry) => entry.trim()));
  });
  return blocks;
}

const names = readdirSync(dir).sort();
const files = new Map(names.map((name) => [name, read(readFileSync(join(dir, name), "utf8"))]));
const workflow = (name: string): Workflow => {
  const found = files.get(name);
  if (found === undefined) throw new Error(`no workflow ${name}`);
  return found;
};
const job = (file: string, name: string): string[] => {
  const found = workflow(file).jobs.get(name);
  if (found === undefined) throw new Error(`no job ${name} in ${file}`);
  return found;
};

/** The lines of the step called `name`, up to the next step. */
function step(lines: readonly string[], name: string): string[] {
  const at = lines.indexOf(`      - name: ${name}`);
  expect(at, name).toBeGreaterThan(-1);
  const end = lines.findIndex((line, index) => index > at && line.startsWith("      - "));
  return lines.slice(at, end === -1 ? undefined : end);
}

const steps = (lines: readonly string[]): string[] =>
  lines.filter((line) => line.startsWith("      - ")).map((line) => line.trim());

describe("the identity npm trusts", () => {
  // Sabotage: adding `id-token: write` to the gate job, or to the workflow's
  // own permissions, turns this red.
  it("is held by release.yml's publish job and by nothing else", () => {
    expect(names).toEqual(["ci.yml", "release.yml"]);
    const release = workflow("release.yml");
    expect([...release.jobs.keys()]).toEqual(["gate", "publish"]);
    expect(permissions(release.head)).toEqual([["contents: read"]]);
    expect(permissions(job("release.yml", "gate"))).toEqual([["contents: read"]]);
    expect(permissions(job("release.yml", "publish"))).toEqual([
      ["contents: read", "id-token: write"],
    ]);
    expect(permissions(workflow("ci.yml").lines)).toEqual([["contents: read"]]);
    const mentions = names.flatMap((name) =>
      workflow(name).lines.filter((line) => /id.token/i.test(line)),
    );
    expect(mentions).toEqual(["      id-token: write"]);
  });

  it("sits beside no dependency install, no restored cache and no package script", () => {
    const publish = job("release.yml", "publish");
    expect(publish).toContain("    needs: gate");
    const uses = publish.filter((line) => /\buses:/.test(line));
    expect(uses.map((line) => /uses: ([^@]+)@/.exec(line)?.[1])).toEqual([
      "actions/checkout",
      "jdx/mise-action",
      "actions/download-artifact",
    ]);
    expect(publish.filter((line) => /cache/.test(line))).toEqual(["          cache: false"]);
    expect(publish).toContain("          persist-credentials: false");
    expect(publish.filter((line) => /pnpm/.test(line))).toEqual(["      MISE_DISABLE_TOOLS: pnpm"]);
    const npm = publish.filter((line) => /\bnp[mx] /.test(line) && !/name:/.test(line));
    expect(npm.map((line) => line.trim())).toEqual([
      'mise exec -- npm publish "$TARBALL" --provenance --ignore-scripts',
    ]);
  });

  it("publishes only after the tag, the floor, the tarball and npm were checked", () => {
    expect(steps(job("release.yml", "publish"))).toEqual([
      expect.stringMatching(/^- uses: actions\/checkout@/),
      expect.stringMatching(/^- uses: jdx\/mise-action@/),
      "- name: Check the tag names the version in package.json",
      "- name: Check npm and node meet the trusted-publishing floor",
      "- name: Download the tarball",
      "- name: Check the tarball is the one the gate job recorded",
      "- name: Check npm does not already show this version",
      "- name: Publish to npm",
      "- name: Print the published version's address",
    ]);
  });
});

describe("the workflows", () => {
  it("publish on a pushed version tag and nowhere else", () => {
    const { head } = workflow("release.yml");
    expect(head.slice(head.indexOf("on:"), head.indexOf("permissions:"))).toEqual([
      "on:",
      "  push:",
      "    tags:",
      '      - "v*.*.*"',
    ]);
    expect(workflow("ci.yml").lines.filter((line) => /publish /.test(line))).toEqual([]);
  });

  it("name no GitHub environment and read no secret", () => {
    for (const [name, { lines }] of files) {
      expect(
        lines.filter((line) => /^\s*environment:|\bsecrets\b|github\.token/.test(line)),
        name,
      ).toEqual([]);
    }
  });

  it("pin every action to a full commit, with its tag beside it", () => {
    for (const [name, { lines }] of files) {
      const uses = lines.filter((line) => /\buses:/.test(line));
      expect(uses.length, name).toBeGreaterThan(0);
      for (const line of uses) {
        expect(line).toMatch(/uses: [\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
      }
    }
  });

  it("refuse a prerelease tag before anything is installed or built", () => {
    const order = steps(job("release.yml", "gate"));
    const at = (name: string) => order.indexOf(`- name: ${name}`);
    expect(at("Check the tag names the version in package.json")).toBeGreaterThan(-1);
    expect(at("Check the tag names the version in package.json")).toBeLessThan(
      at("Install dependencies"),
    );
    expect(at("Install dependencies")).toBeLessThan(at("Full quality gate"));
    expect(at("Full quality gate")).toBeLessThan(at("Pack the tarball"));
  });

  it("run the same pack, record, handover and verify steps in CI and in a release", () => {
    const packing = [
      "Full quality gate",
      "Pack the tarball",
      "Check the checkout is still clean",
      "Check the tarball and record its SHA-256",
    ];
    for (const name of packing) {
      expect(step(job("ci.yml", "gate"), name)).toEqual(step(job("release.yml", "gate"), name));
    }
    const kept = (lines: string[]) => lines.filter((line) => !/retention-days:/.test(line));
    expect(kept(step(job("ci.yml", "gate"), "Upload the tarball"))).toEqual(
      kept(step(job("release.yml", "gate"), "Upload the tarball")),
    );
    const verifying = [
      "Check npm and node meet the trusted-publishing floor",
      "Download the tarball",
      "Check the tarball is the one the gate job recorded",
    ];
    for (const name of verifying) {
      expect(step(job("ci.yml", "tarball"), name)).toEqual(
        step(job("release.yml", "publish"), name),
      );
    }
    for (const file of names) {
      const output = /^ {6}sha256: \$\{\{ steps\.record\.outputs\.sha256 \}\}$/;
      expect(job(file, "gate").filter((line) => output.test(line))).toHaveLength(1);
    }
  });
});
