// The release workflow's checks (`scripts/lib/release-checks.mjs`), and the
// command that runs them, on inputs built here. The tarballs are small ones
// written with `tar`; no packaging tool runs, and the listing a check asks
// npm for in a release is handed to it instead. The real pack is CI's.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkFloor,
  checkNotOnRegistry,
  checkOnBranch,
  checkTag,
  NODE_FLOOR,
  NPM_FLOOR,
  recordTarball,
  tarballName,
  verifyTarball,
} from "../scripts/lib/release-checks.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "riddler-react-release-checks-"));
  made.push(dir);
  return dir;
}

function run(command: string, args: string[], cwd: string): string {
  const done = spawnSync(command, args, { cwd, encoding: "utf8" });
  expect(done.status, `${command} ${args.join(" ")}: ${done.stderr}`).toBe(0);
  return done.stdout.trim();
}

const NAME = "@library/loans";
const FILES = ["package.json", "README.md", "dist/index.js"];

const manifest = (version: string): string => JSON.stringify({ name: NAME, version });

/**
 * A package at 1.2.3 and a directory holding a tarball of `files`, whose own
 * manifest states `inner`.
 */
function packed(files: readonly string[] = FILES, inner = "1.2.3") {
  const base = scratch();
  const root = join(base, "root");
  const dir = join(base, "release");
  mkdirSync(root);
  mkdirSync(dir);
  writeFileSync(join(root, "package.json"), manifest("1.2.3"));
  for (const path of files) {
    const full = join(base, "package", path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, path === "package.json" ? manifest(inner) : `${path}\n`);
  }
  const file = join(dir, "library-loans-1.2.3.tgz");
  run("tar", ["-czf", file, ...files.map((path) => `package/${path}`)], base);
  return { root, dir, file };
}

const ships = (files: readonly string[]) => () => new Set(files);

describe("the tag check", () => {
  it("answers the version of a plain tag package.json agrees with", () => {
    expect(checkTag("v0.2.0", "0.2.0")).toBe("0.2.0");
    expect(checkTag("v10.20.30", "10.20.30")).toBe("10.20.30");
  });

  // Sabotage: dropping the end anchor from the tag pattern in
  // scripts/lib/release-checks.mjs turns this red.
  it("refuses a prerelease or build tag even when package.json states it", () => {
    for (const version of ["0.2.0-rc.1", "0.2.0-0", "0.2.0+5", "0.2.0-rc.1+5"]) {
      expect(() => checkTag(`v${version}`, version), version).toThrow(
        /a prerelease is never published/,
      );
    }
  });

  it("refuses a tag that is not a version", () => {
    for (const tag of ["", "0.2.0", "v0.2", "v0.2.0.1", "v01.2.0", "vv0.2.0", "v0.2.0\n"]) {
      expect(() => checkTag(tag, "0.2.0"), JSON.stringify(tag)).toThrow(/is not v and a plain/);
    }
  });

  it("refuses a tag naming another version than package.json", () => {
    expect(() => checkTag("v0.2.1", "0.2.0")).toThrow("v0.2.1 names 0.2.1 but package.json says");
  });
});

describe("the branch check", () => {
  const git = (root: string, ...args: string[]) =>
    run("git", ["-c", "user.name=Patron", "-c", "user.email=patron@example.com", ...args], root);
  const commit = (root: string, title: string) => {
    git(root, "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", title);
    return git(root, "rev-parse", "HEAD");
  };

  it("passes a commit on the remote branch and refuses one that is not", () => {
    const root = scratch();
    git(root, "init", "-q");
    const first = commit(root, "Lends a copy");
    const second = commit(root, "Returns a copy");
    git(root, "update-ref", "refs/remotes/origin/main", second);
    git(root, "checkout", "-q", first);
    expect(checkOnBranch(root, "main")).toBe(first);
    const aside = commit(root, "Loses a copy");
    expect(() => checkOnBranch(root, "main")).toThrow(`${aside} is not on main`);
  });

  it("refuses when git cannot answer", () => {
    const root = scratch();
    git(root, "init", "-q");
    expect(() => checkOnBranch(root, "main")).toThrow(/could not be read/);
    commit(root, "Lends a copy");
    expect(() => checkOnBranch(root, "absent")).toThrow(/git could not compare/);
  });
});

describe("the registry check", () => {
  const answering = (status: number) => async () => ({ status });

  it("asks for the one version of the scoped package and passes on 404 alone", async () => {
    const asked: string[] = [];
    await checkNotOnRegistry(NAME, "1.2.3", async (address) => {
      asked.push(address);
      return { status: 404 };
    });
    expect(asked).toEqual(["https://registry.npmjs.org/@library%2Floans/1.2.3"]);
  });

  it("refuses a version already there, any other answer, and no answer", async () => {
    await expect(checkNotOnRegistry(NAME, "1.2.3", answering(200))).rejects.toThrow(
      `${NAME} 1.2.3 is already on npm`,
    );
    for (const status of [301, 401, 429, 500]) {
      await expect(checkNotOnRegistry(NAME, "1.2.3", answering(status))).rejects.toThrow(
        `answered ${status}`,
      );
    }
    const down = async () => {
      throw new Error("no route");
    };
    await expect(checkNotOnRegistry(NAME, "1.2.3", down)).rejects.toThrow(/could not be asked/);
  });
});

describe("the toolchain floor", () => {
  it("passes the floor itself and anything above it", () => {
    expect([NODE_FLOOR, NPM_FLOOR]).toEqual(["22.14.0", "11.5.1"]);
    for (const [node, npm] of [
      ["22.14.0", "11.5.1"],
      ["24.0.0", "11.19.0"],
      ["22.14.1", "12.0.0"],
    ] as const) {
      expect(() => checkFloor({ node, npm }), `${node} ${npm}`).not.toThrow();
    }
  });

  // Sabotage: raising NPM_FLOOR above the npm present, or answering true from
  // `atLeast`, turns this describe red.
  it("refuses an npm or a node below it, compared as numbers", () => {
    for (const npm of ["10.9.2", "11.5.0", "11.4.9", "9.99.99", "11.5.1-pre.0", ""]) {
      expect(() => checkFloor({ node: "24.0.0", npm }), npm).toThrow(`npm ${npm} is not a release`);
    }
    for (const node of ["20.19.0", "22.13.9", "22.2.0"]) {
      expect(() => checkFloor({ node, npm: "11.19.0" }), node).toThrow(`node ${node} is not`);
    }
  });
});

describe("recording a packed tarball", () => {
  it("names the file as npm does", () => {
    expect(tarballName("@riddler/react", "0.1.0")).toBe("riddler-react-0.1.0.tgz");
    expect(tarballName("loans", "1.2.3")).toBe("loans-1.2.3.tgz");
  });

  it("answers the path, the SHA-256 and the file count", () => {
    const { root, dir, file } = packed();
    expect(recordTarball(root, dir, ships(FILES))).toEqual({
      file,
      sha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
      files: 3,
    });
  });

  // Sabotage: reading `extra` as empty in recordTarball turns this red.
  it("refuses a tarball holding a file the package does not ship", () => {
    const { root, dir } = packed([...FILES, "notes.txt"]);
    expect(() => recordTarball(root, dir, ships(FILES))).toThrow(
      "extra: package/notes.txt; missing: none",
    );
  });

  it("refuses a tarball missing a file the package ships, or holding one twice", () => {
    const short = packed(["package.json", "README.md"]);
    expect(() => recordTarball(short.root, short.dir, ships(FILES))).toThrow(
      "extra: none; missing: package/dist/index.js",
    );
    const twice = packed([...FILES, "README.md"]);
    expect(() => recordTarball(twice.root, twice.dir, ships(FILES))).toThrow(
      "extra: package/README.md; missing: none",
    );
  });

  it("refuses when the packaging tool gives no listing", () => {
    const { root, dir } = packed();
    expect(() => recordTarball(root, dir, () => "refused")).toThrow(/could not be read: refused/);
  });

  it("refuses a tarball whose own manifest states another version", () => {
    const { root, dir } = packed(FILES, "1.2.4");
    expect(() => recordTarball(root, dir, ships(FILES))).toThrow(
      `the tarball holds ${NAME} 1.2.4, not ${NAME} 1.2.3`,
    );
  });
});

describe("verifying a handed-over tarball", () => {
  const recorded = (from: { root: string; dir: string }) =>
    recordTarball(from.root, from.dir, ships(FILES)).sha256;

  it("answers the path of the tarball that was recorded", () => {
    const it = packed();
    expect(verifyTarball(it.root, it.dir, recorded(it))).toBe(it.file);
  });

  // Sabotage: skipping the SHA-256 comparison in verifyTarball turns this red.
  it("refuses a tarball with one byte changed", () => {
    const it = packed();
    const sha256 = recorded(it);
    const bytes = readFileSync(it.file);
    // Byte 9 of a gzip header names the operating system: the content still
    // unpacks the same, so nothing but the SHA-256 can tell.
    bytes.writeUInt8(bytes.readUInt8(9) ^ 1, 9);
    writeFileSync(it.file, bytes);
    expect(() => verifyTarball(it.root, it.dir, sha256)).toThrow(/the tarball has SHA-256/);
  });

  // Sabotage: dropping the file count from soleTarball turns this red.
  it("refuses any other file beside it, another name, and an empty directory", () => {
    const it = packed();
    const sha256 = recorded(it);
    const other = join(it.dir, "library-loans-9.9.9.tgz");
    writeFileSync(other, "");
    expect(() => verifyTarball(it.root, it.dir, sha256)).toThrow(/and no other file, found:/);
    rmSync(it.file);
    expect(() => verifyTarball(it.root, it.dir, sha256)).toThrow(/found: library-loans-9\.9\.9/);
    rmSync(other);
    expect(() => verifyTarball(it.root, it.dir, sha256)).toThrow(/found: $/);
    expect(() => verifyTarball(it.root, join(it.dir, "absent"), sha256)).toThrow(/found: $/);
  });

  it("refuses a directory in the tarball's place", () => {
    const it = packed();
    const sha256 = recorded(it);
    renameSync(it.file, join(it.root, "aside.tgz"));
    mkdirSync(it.file);
    expect(() => verifyTarball(it.root, it.dir, sha256)).toThrow(/is not a regular file/);
  });

  it("refuses when nothing usable was recorded", () => {
    const it = packed();
    for (const sha256 of ["", "abc", recorded(it).toUpperCase()]) {
      expect(() => verifyTarball(it.root, it.dir, sha256)).toThrow(/no SHA-256 was recorded/);
    }
  });
});

describe("the command the workflows call", () => {
  const { name, version } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as {
    name: string;
    version: string;
  };

  function command(...args: string[]) {
    const output = join(scratch(), "output");
    writeFileSync(output, "");
    const done = spawnSync(process.execPath, [join(repo, "scripts/release-checks.mjs"), ...args], {
      encoding: "utf8",
      env: { ...process.env, GITHUB_OUTPUT: output },
    });
    return { ...done, output: readFileSync(output, "utf8") };
  }

  it("exits 0 for this package's own tag and 1, saying why, for a prerelease of it", () => {
    expect(command("tag", "--tag", `v${version}`)).toMatchObject({
      status: 0,
      stdout: `release-checks: ok   v${version} matches package.json version ${version}\n`,
    });
    const refused = command("tag", "--tag", `v${version}-rc.1`);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(/^::error::.*a prerelease is never published; nothing is/);
  });

  it("hands on the path of a verified tarball, and nothing for a changed one", () => {
    const base = scratch();
    const file = join(base, "release", tarballName(name, version));
    mkdirSync(join(base, "package"));
    mkdirSync(join(base, "release"));
    writeFileSync(join(base, "package/package.json"), JSON.stringify({ name, version }));
    run("tar", ["-czf", file, "package/package.json"], base);
    const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
    const verify = () => command("verify", "--dir", dirname(file), "--sha256", sha256);
    expect(verify()).toMatchObject({ status: 0, output: `tarball=${file}\n` });
    appendFileSync(file, "x");
    expect(verify()).toMatchObject({ status: 1, output: "" });
  });

  it("refuses an empty or missing option and an unknown command", () => {
    expect(command("verify", "--dir", ".", "--sha256", "").stderr).toMatch(/needs --sha256/);
    expect(command("tag").status).toBe(1);
    expect(command("tag", "--other", "x").status).toBe(1);
    expect(command("upload").status).toBe(2);
    expect(command().status).toBe(2);
  });
});
