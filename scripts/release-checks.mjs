// The checks the release workflow makes, one command each.
//
//   node scripts/release-checks.mjs branch --default-branch <name>
//   node scripts/release-checks.mjs tag --tag <tag>
//   node scripts/release-checks.mjs registry
//   node scripts/release-checks.mjs floor
//   node scripts/release-checks.mjs record --dir <dir>
//   node scripts/release-checks.mjs verify --dir <dir> --sha256 <hex>
//
// Each reads the package this script sits in. A check that does not hold
// prints why and exits 1. `record` checks the tarball a pack just wrote into
// <dir> and gives its SHA-256 as the step output `sha256`; `verify` checks the
// tarball in <dir> against that value and gives its path as the step output
// `tarball`. Neither packs or publishes anything. The checks themselves are in
// `scripts/lib/release-checks.mjs`.

import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  checkFloor,
  checkNotOnRegistry,
  checkOnBranch,
  checkTag,
  Refusal,
  readManifest,
  recordTarball,
  verifyTarball,
} from "./lib/release-checks.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

function stepOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

const commands = {
  branch: {
    needs: ["default-branch"],
    run: (given) => {
      const branch = given["default-branch"];
      return `${checkOnBranch(root, branch)} is on ${branch}`;
    },
  },
  tag: {
    needs: ["tag"],
    run: (given) => {
      const version = checkTag(given.tag, readManifest(root).version);
      return `${given.tag} matches package.json version ${version}`;
    },
  },
  registry: {
    needs: [],
    run: async () => {
      const { name, version } = readManifest(root);
      await checkNotOnRegistry(name, version);
      return `${name} ${version} is not on npm yet`;
    },
  },
  floor: {
    needs: [],
    run: () => {
      const asked = spawnSync("npm", ["--version"], { encoding: "utf8" });
      const have = { node: process.versions.node, npm: (asked.stdout ?? "").trim() };
      checkFloor(have);
      return `node ${have.node}, npm ${have.npm}`;
    },
  },
  record: {
    needs: ["dir"],
    run: (given) => {
      const { file, sha256, files } = recordTarball(root, resolve(given.dir));
      stepOutput("sha256", sha256);
      return `${file} holds the ${files} files the package ships\nsha256 ${sha256}`;
    },
  },
  verify: {
    needs: ["dir", "sha256"],
    run: (given) => {
      const file = verifyTarball(root, resolve(given.dir), given.sha256);
      stepOutput("tarball", file);
      return `${file} is the tarball that was recorded\nsha256 ${given.sha256}`;
    },
  },
};

const [name, ...rest] = process.argv.slice(2);
const command = Object.hasOwn(commands, name ?? "") ? commands[name] : undefined;
if (command === undefined) {
  console.error(`release-checks: expected one of ${Object.keys(commands).join(", ")}`);
  process.exit(2);
}

try {
  const options = Object.fromEntries(command.needs.map((need) => [need, { type: "string" }]));
  const { values } = parseArgs({ args: rest, options });
  for (const need of command.needs) {
    if (!values[need]) throw new Refusal(`${name} needs --${need}`);
  }
  console.log(`release-checks: ok   ${await command.run(values)}`);
} catch (error) {
  const why = error instanceof Refusal ? error.message : (error?.stack ?? String(error));
  console.error(`::error::${why.replaceAll("\n", " ")}; nothing is published`);
  process.exit(1);
}
