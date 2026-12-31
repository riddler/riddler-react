// The checks the release workflow makes before it uploads a tarball, one
// function each, so the suite can run them on inputs it builds itself.
//
// Each function returns what it established and throws a `Refusal` saying why
// when the check does not hold. `scripts/release-checks.mjs` is the command
// the workflows call; it turns a refusal into a non-zero exit.
//
// The publishing job runs these from a checkout with no dependency installed,
// so this module and what it imports use Node built-ins only.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { packedFiles } from "./publish-checks.mjs";

/** What npm trusted publishing asks of the toolchain that publishes. */
export const NODE_FLOOR = "22.14.0";
export const NPM_FLOOR = "11.5.1";

/** A check that did not hold, as against a fault in the check itself. */
export class Refusal extends Error {}

const NUMBER = "(0|[1-9][0-9]*)";
const VERSION = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}$`);
const TAG = new RegExp(`^v${NUMBER}\\.${NUMBER}\\.${NUMBER}$`);

export function readManifest(root) {
  return JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
}

/**
 * The version `tag` names. A release tag is `v` and three plain numbers: one
 * with a prerelease or a build part is refused, because the publish names no
 * dist-tag and so moves `latest`. The version must also be the one the
 * manifest states.
 */
export function checkTag(tag, manifestVersion) {
  if (!TAG.test(tag)) {
    throw new Refusal(
      `${tag} is not v and a plain major.minor.patch version; a prerelease is never published`,
    );
  }
  const version = tag.slice(1);
  if (version !== manifestVersion) {
    throw new Refusal(`${tag} names ${version} but package.json says ${manifestVersion}`);
  }
  return version;
}

/** The commit checked out at `root`, which must be on `origin/<branch>`. */
export function checkOnBranch(root, branch) {
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const head = git("rev-parse", "HEAD^{commit}");
  if (head.status !== 0) {
    throw new Refusal(`the checked-out commit could not be read: ${head.stderr}`.trim());
  }
  const commit = head.stdout.trim();
  const ancestry = git("merge-base", "--is-ancestor", commit, `refs/remotes/origin/${branch}`);
  if (ancestry.status === 1) {
    throw new Refusal(`${commit} is not on ${branch}`);
  }
  if (ancestry.status !== 0) {
    throw new Refusal(`git could not compare ${commit} with ${branch}: ${ancestry.stderr}`.trim());
  }
  return commit;
}

/**
 * Asks the public registry, anonymously, for one version of the package. Only
 * a 404 passes: a version npm already shows is never published again, and any
 * other answer is not an answer.
 */
export async function checkNotOnRegistry(name, version, ask = fetch) {
  const address = `https://registry.npmjs.org/${name.replaceAll("/", "%2F")}/${version}`;
  let status;
  try {
    ({ status } = await ask(address, {
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    }));
  } catch (error) {
    throw new Refusal(`the npm registry could not be asked for ${name} ${version}: ${error}`);
  }
  if (status === 200) {
    throw new Refusal(`${name} ${version} is already on npm; reported, not published again`);
  }
  if (status !== 404) {
    throw new Refusal(`the npm registry answered ${status} for ${name} ${version}`);
  }
}

function atLeast(floor, have) {
  const read = VERSION.exec(have);
  if (read === null) return false;
  const wanted = VERSION.exec(floor);
  for (let part = 1; part <= 3; part += 1) {
    const difference = Number(read[part]) - Number(wanted[part]);
    if (difference !== 0) return difference > 0;
  }
  return true;
}

/** Refuses a node or an npm below what trusted publishing needs. */
export function checkFloor({ node, npm }) {
  if (!atLeast(NODE_FLOOR, node)) {
    throw new Refusal(`node ${node} is not a release at or above ${NODE_FLOOR}`);
  }
  if (!atLeast(NPM_FLOOR, npm)) {
    throw new Refusal(`npm ${npm} is not a release at or above ${NPM_FLOOR}`);
  }
}

/** The file name npm gives the tarball of `name` at `version`. */
export function tarballName(name, version) {
  return `${name.replace(/^@/, "").replaceAll("/", "-")}-${version}.tgz`;
}

function tar(args, what) {
  const run = spawnSync("tar", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) {
    throw new Refusal(`${what} could not be read from the tarball: ${run.stderr ?? run.error}`);
  }
  return run.stdout;
}

/** The one file in `dir`, which must be this package's tarball by name. */
function soleTarball(root, dir) {
  const { name, version } = readManifest(root);
  const expected = tarballName(name, version);
  const present = existsSync(dir) ? readdirSync(dir).sort() : [];
  if (present.length !== 1 || present[0] !== expected) {
    throw new Refusal(`expected ${expected} and no other file, found: ${present.join(", ")}`);
  }
  const file = join(dir, expected);
  if (!lstatSync(file).isFile()) {
    throw new Refusal(`${expected} is not a regular file`);
  }
  return file;
}

function sha256Of(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** npm publishes under the name and version inside the tarball, so they are read there. */
function checkInnerManifest(root, file) {
  const outer = readManifest(root);
  const inner = JSON.parse(tar(["-xzOf", file, "package/package.json"], "package.json"));
  if (inner.name !== outer.name || inner.version !== outer.version) {
    throw new Refusal(
      `the tarball holds ${inner.name} ${inner.version}, not ${outer.name} ${outer.version}`,
    );
  }
}

/**
 * Checks the tarball just packed into `dir` from the built package at `root`,
 * and answers its path and SHA-256. Its file list must be the packaging
 * tool's own answer for what the package ships (`packedFiles`).
 */
export function recordTarball(root, dir, listing = packedFiles) {
  const file = soleTarball(root, dir);
  const shipped = listing(root);
  if (typeof shipped === "string") {
    throw new Refusal(`what the package ships could not be read: ${shipped}`);
  }
  const wanted = new Set([...shipped].map((path) => `package/${path}`));
  const held = tar(["-tzf", file], "the file list").split("\n").filter(Boolean);
  const extra = held.filter((path, index) => !wanted.has(path) || held.indexOf(path) !== index);
  const missing = [...wanted].filter((path) => !held.includes(path));
  if (extra.length > 0 || missing.length > 0) {
    throw new Refusal(
      `the tarball is not what the package ships; extra: ${extra.join(", ") || "none"}; ` +
        `missing: ${missing.join(", ") || "none"}`,
    );
  }
  checkInnerManifest(root, file);
  return { file, sha256: sha256Of(file), files: held.length };
}

/**
 * Checks that `dir` holds this package's tarball, no other file, and the bytes
 * whose SHA-256 was recorded when it was packed. Answers its path. `root` is a
 * checkout and needs no build.
 */
export function verifyTarball(root, dir, recorded) {
  if (!/^[0-9a-f]{64}$/.test(recorded)) {
    throw new Refusal(`no SHA-256 was recorded for the tarball (got "${recorded}")`);
  }
  const file = soleTarball(root, dir);
  const have = sha256Of(file);
  if (have !== recorded) {
    throw new Refusal(`the tarball has SHA-256 ${have}, but ${recorded} was recorded`);
  }
  checkInnerManifest(root, file);
  return file;
}
