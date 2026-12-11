// The only writer of `vendor/`: copies the files this package is typed from
// out of a sibling repository at a release tag, and checks the copies.
//
//   node scripts/vendor.mjs refresh <source> <tag> [--from <local clone>]
//   node scripts/vendor.mjs verify
//
// The typed surface comes from files other repositories publish, never from a
// package edge: nothing here is a dependency, and a consumer's install fetches
// none of it. Each source below names its repository and the files taken from
// it. `refresh` reads those files at one tag - from a local clone given with
// `--from`, or else from a shallow clone of the repository into a temporary
// directory - writes them under `vendor/<source>/`, and rewrites that source's
// entry in `vendor/vendored.json` with the tag, the commit the tag names and
// the SHA-256 of each file. Nothing in either repository is written; the clone
// is read and removed.
//
// `verify` is a gate stage. It reads `vendor/vendored.json` and fails when a
// vendored file is missing, when a file's bytes no longer hash to the recorded
// SHA-256, or when `vendor/` holds a file no entry names. A vendored file is
// therefore changed only by `refresh`: an edit by hand turns the gate red.
//
// A second source is a second row in SOURCES and a second key in
// `vendored.json`; refreshing one source leaves every other entry as it was.
//
// This is development tooling: it is not in the package's `files` list and
// never ships.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const vendorDir = join(packageRoot, "vendor");
const recordPath = join(vendorDir, "vendored.json");
const recordName = "vendored.json";

/** Each source: the repository it is read from and the paths taken at the tag. */
const SOURCES = {
  riddler: {
    repository: "https://github.com/riddler/riddler-ex",
    files: [
      "priv/schemas/presented-answer.schema.json",
      "priv/schemas/submit.schema.json",
      "priv/schemas/finding.schema.json",
    ],
  },
  riddler_graphql: {
    repository: "https://github.com/riddler/riddler_graphql",
    files: ["priv/riddler_graphql.graphql"],
  },
};

function die(message) {
  console.error(`vendor: ${message}`);
  process.exit(1);
}

// A failed git command throws rather than exiting, so `refresh` still removes
// its temporary clone on the way out; the command line reports it.
function git(args, cwd) {
  const run = spawnSync("git", args, { cwd, encoding: "buffer" });
  if (run.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${run.stderr.toString("utf8").trim()}`);
  }
  return run.stdout;
}

/** The owner and name a repository URL ends in, in any of git's URL forms. */
function repositoryName(url) {
  return url
    .trim()
    .replace(/\.git$/, "")
    .split(/[/:]/)
    .slice(-2)
    .join("/");
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readRecord() {
  if (!existsSync(recordPath)) {
    return { sources: {} };
  }
  return JSON.parse(readFileSync(recordPath, "utf8"));
}

function writeRecord(record) {
  const sorted = { sources: {} };
  for (const name of Object.keys(record.sources).sort()) {
    sorted.sources[name] = record.sources[name];
  }
  writeFileSync(recordPath, `${JSON.stringify(sorted, null, 2)}\n`);
}

function refresh(sourceName, tag, from) {
  const source = SOURCES[sourceName];
  if (!source) {
    throw new Error(
      `no source named ${sourceName}; the sources are ${Object.keys(SOURCES).join(", ")}`,
    );
  }
  if (!tag) {
    throw new Error("refresh takes a tag");
  }

  const scratch = mkdtempSync(join(tmpdir(), "riddler-react-vendor-"));
  try {
    let clone = from;
    if (clone) {
      // A local clone is read only when it is a clone of the source's own
      // repository, since the record names that repository, not the clone.
      const origin = git(["remote", "get-url", "origin"], clone).toString("utf8");
      if (repositoryName(origin) !== repositoryName(source.repository)) {
        throw new Error(`${clone} is a clone of ${origin.trim()}, not ${source.repository}`);
      }
    } else {
      clone = join(scratch, "clone");
      git(["clone", "--quiet", "--depth", "1", "--branch", tag, source.repository, clone]);
    }

    const ref = `refs/tags/${tag}`;
    git(["rev-parse", "--quiet", "--verify", ref], clone);
    const commit = git(["rev-parse", `${ref}^{commit}`], clone)
      .toString("utf8")
      .trim();

    // Every file is read before anything under vendor/ is touched, so a tag
    // that lacks one of them leaves vendor/ as it was.
    const read = source.files.map((path) => ({
      path,
      bytes: git(["show", `${commit}:${path}`], clone),
    }));

    const targetDir = join(vendorDir, sourceName);
    rmSync(targetDir, { recursive: true, force: true });
    mkdirSync(targetDir, { recursive: true });
    const files = read.map(({ path, bytes }) => {
      const vendored = join(targetDir, basename(path));
      writeFileSync(vendored, bytes);
      return { path, vendored: toPackagePath(vendored), sha256: sha256(bytes) };
    });

    const record = readRecord();
    record.sources[sourceName] = { repository: source.repository, tag, commit, files };
    writeRecord(record);
    console.log(`vendor: ${sourceName} at ${tag} (${commit}), ${files.length} files`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function filesUnder(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...filesUnder(full));
    } else {
      found.push(full);
    }
  }
  return found;
}

function toPackagePath(path) {
  return relative(packageRoot, path).split(sep).join("/");
}

function verify() {
  if (!existsSync(recordPath)) {
    die(`${toPackagePath(recordPath)} is missing`);
  }
  const record = readRecord();
  const failures = [];
  const named = new Set([toPackagePath(recordPath)]);

  for (const [name, entry] of Object.entries(record.sources)) {
    for (const file of entry.files) {
      named.add(file.vendored);
      const full = join(packageRoot, file.vendored);
      if (!existsSync(full)) {
        failures.push(`${file.vendored} (${name}) is missing`);
        continue;
      }
      const actual = sha256(readFileSync(full));
      if (actual !== file.sha256) {
        failures.push(
          `${file.vendored} (${name} at ${entry.tag}) hashes to ${actual}, not the recorded ${file.sha256}`,
        );
      }
    }
  }

  for (const full of filesUnder(vendorDir)) {
    const path = toPackagePath(full);
    if (!named.has(path)) {
      failures.push(`${path} is in vendor/ but no entry in ${recordName} names it`);
    }
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`vendor: FAIL ${failure}`);
    }
    die("the vendored files differ from the record; refresh them with `refresh <source> <tag>`");
  }
  console.log(`vendor: ok   ${named.size - 1} vendored files match ${recordName}`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "refresh") {
  const fromAt = rest.indexOf("--from");
  const from = fromAt === -1 ? undefined : rest[fromAt + 1];
  const positional = fromAt === -1 ? rest : rest.filter((_, i) => i !== fromAt && i !== fromAt + 1);
  try {
    if (fromAt !== -1 && !from) {
      throw new Error("--from takes the path of a local clone");
    }
    refresh(positional[0], positional[1], from);
  } catch (error) {
    die(error instanceof Error ? error.message : String(error));
  }
} else if (command === "verify") {
  verify();
} else {
  die("usage: vendor.mjs refresh <source> <tag> [--from <local clone>] | vendor.mjs verify");
}
