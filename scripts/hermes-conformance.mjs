// Runs every Journey scenario of the headless core under a standalone Hermes
// VM and compares the event logs with a run of the same scenarios under the
// server runtime.
//
//   node scripts/hermes-conformance.mjs --tools <dir> [--out <dir>] [--record <file>]
//
// WHAT THIS IS EVIDENCE OF. The README says the core assumes no host
// environment, so it runs unchanged on a server runtime, in a browser and on
// React Native's JavaScript engine. The gate's neutrality stage checks the
// source for the constructs that would make that false, which is a check on
// the text. This is a check on a run: the core's Journey machine, driven
// through the built-in GraphQL transport over a fake `fetch` that answers from
// the recorded fixtures, through every state transition the machine has, on
// the engine React Native uses, compared event by event with what the server
// runtime answered. A text check cannot see a behaviour difference between two
// engines, and a behaviour difference is what would make the sentence untrue.
// The scenarios are `test/engines/scenarios.ts`; the suite runs them too
// (`test/engine-scenarios.test.ts`) and holds each one to what it shows.
//
// ZERO DIFFERENCES IN EVERY SCENARIO IS THE RESULT THAT MEANS ANYTHING. A
// difference is a finding about the core or about the engine, to be recorded
// and explained; it is never answered by dropping the scenario from the run or
// by narrowing what the README claims. So this script excludes nothing: it
// runs every scenario the module lists, and it exits non-zero when any
// scenario's logs differ, naming every event that diverged.
//
// WHAT IT BUILDS, AND WHY THE VM NEEDS A BUNDLE AT ALL. The VM has no module
// loader and no filesystem: there is no `require`, no `import`, and nothing to
// read the fixtures off disk with. So the run is bundled into one
// self-contained file, and the fixtures travel in it as data. The bundle is
// checked for a host module specifier before it is run, and the check refuses
// rather than warns: a bundle that reached one would not be evidence about a
// host that has none.
//
// THE SERVER RUNTIME RUNS THE SAME BUNDLE INPUTS. Both engines are given one
// generated entry, one set of fixtures, one bundler. What differs between the
// two artifacts is the engine, the bundler's output target and one lowering
// pass, so a difference in the logs is a difference in the engine rather than
// in what was fed to it.
//
// THE LOWERING PASS, AND THE LIMIT IT PUTS ON THE CLAIM. The standalone VM
// distributed as a command-line build is an older release than the engine
// current React Native ships: it refuses the `class` keyword and an `async`
// function outright. The VM's bundle therefore targets an output language
// older than `async`, which the bundler lowers to a generator the VM runs, and
// is then put through a class transform. Both passes are for the standalone
// VM, and the proof this script produces is a proof against that VM. It is
// evidence about the engine family and about this package's use of the
// language; it is not a run on the exact engine build an application ships,
// and the README says so rather than claiming more.
//
// WHY THE TOOLCHAIN IS NOT A DEPENDENCY. The VM, the bundler and the class
// transform are development tools for producing this evidence by hand, not
// things this package needs to build or to run. They live in a tool directory
// outside the repository, named by `--tools` or by RIDDLER_HERMES_TOOLS, and
// nothing here is added to `package.json`. This script is not a gate stage:
// the gate runs where the tool directory is absent, CI included.
//
// THE RECORD A RUN LEAVES. With `--record <file>` the run writes what it found
// as a small JSON record: the local date, the VM's release and bytecode
// version, the bundler's and the transform's versions, a sha256 over the
// measured inputs (`src/`, the scenarios, the fixtures, this script,
// `package.json` and the lockfile), and each scenario's events, transitions
// and requests on both engines with the differences between them.
// `conformance/engine-proof.json` is the record of the run the README states.
// The suite holds the README and the record to each other, and the record's
// per-scenario counts to a run of the scenarios on the server runtime
// (`test/engine-proof.test.ts`, `test/engine-scenarios.test.ts`), so a
// scenario that changes or a core that answers differently turns the gate red
// until the proof is run again. The hash is not checked by the gate: it is
// there so that a reader holding a later tree can tell, by computing it the
// same way, whether that tree is the one measured. The record names no
// commit: a commit of a branch is replaced when the branch is merged by a
// rebase, and the hash of the inputs survives that.
//
// HOW TO FILL A TOOL DIRECTORY. The VM comes from the command-line release
// archive published for this platform by the engine's own project, unpacked in
// that directory so that `hermes` sits at its top. The bundler (`esbuild`),
// the transform runner (`@babel/core`) and the class transform
// (`@babel/plugin-transform-classes`) are installed into that same directory
// with a package manager, run with that directory as the working directory.
// The transform is loaded as a module, so either the CommonJS releases or the
// module-only ones serve.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const fixturesDir = join(repoRoot, "test", "fixtures", "journeys");

/**
 * The host module specifiers a bundle for the VM must not carry.
 *
 * The rule is the prefix and the bare names together: a bundler asked for a
 * platform-neutral output refuses to resolve either, so one appearing in the
 * output would mean it was written rather than resolved. The check reads the
 * built file because that is the artifact the VM is handed.
 */
const HOST_MODULE_PATTERN =
  /\bnode:[a-z_]+|\b(?:require|import)\(\s*["'](?:fs|path|url|process|os|crypto|child_process)["']/;

/** The paths whose content a run measures, and so the paths the record's hash covers. */
const MEASURED_INPUTS = [
  "src",
  "test/engines",
  "test/fixtures/journeys",
  "scripts/hermes-conformance.mjs",
  "package.json",
  "pnpm-lock.yaml",
];

function usage(problem) {
  process.stderr.write(`${problem}\n\n`);
  process.stderr.write("usage: node scripts/hermes-conformance.mjs --tools <dir>");
  process.stderr.write(" [--out <dir>] [--record <file>]\n");
  process.stderr.write("  --tools  a directory holding the VM and the bundling tools,\n");
  process.stderr.write("           or set RIDDLER_HERMES_TOOLS instead\n");
  process.stderr.write("  --out    where the bundles are written; tmp/hermes by default\n");
  process.stderr.write("  --record write the run's result as a JSON record to this file\n");
  process.exit(2);
}

function readArguments(argv) {
  const parsed = { tools: process.env.RIDDLER_HERMES_TOOLS ?? null, out: null, record: null };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === "--tools" || flag === "--out" || flag === "--record") {
      if (value === undefined) usage(`${flag} wants a value`);
      parsed[flag.slice(2)] = value;
      index += 1;
      continue;
    }
    usage(`unknown argument ${flag}`);
  }
  if (parsed.tools === null) usage("no tool directory: pass --tools or set RIDDLER_HERMES_TOOLS");
  return parsed;
}

/**
 * The tools, resolved out of the tool directory.
 *
 * Each one is reported by what it is rather than by the path it was looked for
 * at, and every missing one is named at once: a reader filling the directory
 * for the first time should learn the whole list from one run. Each package is
 * resolved from the directory and loaded as a module, so a module-only release
 * loads as well as a CommonJS one.
 */
async function resolveTools(toolsDir) {
  const root = resolve(toolsDir);
  const missing = [];
  const vm = join(root, "hermes");
  if (!existsSync(vm)) missing.push("the VM, as `hermes` at the top of the directory");
  const require = createRequire(pathToFileURL(join(root, "noop.mjs")));
  const load = async (specifier, what) => {
    let file;
    try {
      file = require.resolve(specifier);
    } catch {
      missing.push(`${what}, as \`${specifier}\` installed in the directory`);
      return null;
    }
    const loaded = await import(pathToFileURL(file).href);
    const manifest = JSON.parse(
      readFileSync(join(root, "node_modules", ...specifier.split("/"), "package.json"), "utf8"),
    );
    return { module: loaded, version: manifest.version };
  };
  const esbuild = await load("esbuild", "the bundler");
  const babel = await load("@babel/core", "the transform runner");
  const classes = await load("@babel/plugin-transform-classes", "the class transform");
  if (missing.length > 0) {
    process.stderr.write("the tool directory is missing:\n");
    for (const item of missing) process.stderr.write(`  - ${item}\n`);
    process.stderr.write("\nThe header of this script says what fills it.\n");
    process.exit(2);
  }
  return {
    vm,
    esbuild: esbuild.module.build ? esbuild.module : esbuild.module.default,
    babel: babel.module.transformSync ? babel.module : babel.module.default,
    classes: classes.module.default ?? classes.module,
    versions: { esbuild: esbuild.version, babel: babel.version, classes: classes.version },
  };
}

/** The fixtures index and every file it names, parsed. */
function loadFixtures() {
  const index = JSON.parse(readFileSync(join(fixturesDir, "fixtures.json"), "utf8"));
  const bodies = {};
  for (const entry of index.fixtures) {
    bodies[entry.file] = JSON.parse(readFileSync(join(fixturesDir, entry.file), "utf8"));
  }
  return {
    entries: index.fixtures.map(({ file, operation }) => ({ file, operation })),
    bodies,
  };
}

/** The entry both engines run, and the fixtures it carries. */
function writeSources(outDir, fixtures) {
  mkdirSync(outDir, { recursive: true });
  const runner = join(repoRoot, "test", "engines", "scenarios.ts");
  writeFileSync(
    join(outDir, "fixtures-data.ts"),
    `export const fixtures = ${JSON.stringify(fixtures)};\n`,
    "utf8",
  );
  // `print` is the VM's only output channel; a server runtime has the console
  // instead. The entry asks which it is given rather than being generated
  // twice, so both engines run one text. A throw that escapes the run prints
  // one line, which the report count then refuses.
  writeFileSync(
    join(outDir, "entry.ts"),
    [
      `import { runScenarios } from ${JSON.stringify(runner)};`,
      `import { fixtures } from "./fixtures-data.js";`,
      ``,
      `declare const print: ((line: string) => void) | undefined;`,
      `const emit = (line: string): void => {`,
      `  if (typeof print === "function") print(line);`,
      `  else console.log(line);`,
      `};`,
      ``,
      `runScenarios(fixtures).then(`,
      `  (results) => {`,
      `    for (const result of results) emit(JSON.stringify(result));`,
      `  },`,
      `  (error: unknown) => {`,
      `    emit("the run threw: " + (error instanceof Error ? error.message : String(error)));`,
      `  },`,
      `);`,
      ``,
    ].join("\n"),
    "utf8",
  );
  return join(outDir, "entry.ts");
}

/**
 * Bundles the entry for one engine.
 *
 * The VM has no module loader, so its bundle is a single script; the server
 * runtime reads a module. Neither is given a platform, because a bundle that
 * resolved a host module for either one would not be the same run.
 */
async function bundle(esbuild, entry, outfile, forVM) {
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "neutral",
    format: forVM ? "iife" : "esm",
    target: forVM ? "es2016" : "es2020",
    logLevel: "warning",
  });
  return outfile;
}

/**
 * Lowers the class keyword out of the bundle the VM will run.
 *
 * The bundler's older output target keeps the keyword, and the standalone VM
 * refuses it, so this pass is what stands between the two.
 */
function lower(babel, classes, source) {
  const lowered = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    compact: false,
    plugins: [classes],
  });
  if (lowered === null || typeof lowered.code !== "string") {
    throw new Error("the class transform answered no code");
  }
  return lowered.code;
}

/** Reads one result per scenario out of an engine's output, one per line. */
function readResults(text, engine) {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  return lines.map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`${engine} printed a line that is not a result: ${line}`);
    }
  });
}

/**
 * Every way two logs of one scenario differ, event by event. An event present
 * on one side and absent on the other is a difference in its own right.
 */
function logDifferences(node, vm) {
  const differences = [];
  if (node.scenario !== vm.scenario) {
    differences.push(`the scenarios differ: ${node.scenario} and ${vm.scenario}`);
  }
  const length = Math.max(node.events.length, vm.events.length);
  for (let index = 0; index < length; index += 1) {
    const left = JSON.stringify(node.events[index] ?? null);
    const right = JSON.stringify(vm.events[index] ?? null);
    if (left !== right) {
      differences.push(`event ${index}: the server runtime ${left}, the VM ${right}`);
    }
  }
  return differences;
}

/** A sha256 over every measured input's path and bytes, in path order. */
function inputsHash() {
  const files = [];
  const walk = (path) => {
    if (statSync(path).isDirectory()) {
      for (const entry of readdirSync(path)) walk(join(path, entry));
    } else {
      files.push(path);
    }
  };
  for (const input of MEASURED_INPUTS) walk(join(repoRoot, input));
  const hash = createHash("sha256");
  for (const file of files.map((f) => relative(repoRoot, f).split(sep).join("/")).sort()) {
    hash.update(`${file}\0`);
    hash.update(readFileSync(join(repoRoot, file)));
    hash.update("\0");
  }
  return `sha256:${hash.digest("hex")}`;
}

/** The VM's release and bytecode version, read off what `--version` printed. */
function vmVersion(text) {
  const release = /Hermes release version:\s*(\S+)/.exec(text)?.[1];
  const bytecode = /HBC bytecode version:\s*(\d+)/.exec(text)?.[1];
  if (release === undefined || bytecode === undefined) {
    throw new Error("the VM's --version names no release or no bytecode version");
  }
  return { release, bytecode: Number(bytecode) };
}

/** The local date, as the README dates a run. */
function localDate() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const count = (result, key) => result.events.filter((event) => key in event).length;

async function main() {
  const parsed = readArguments(process.argv.slice(2));
  const tools = await resolveTools(parsed.tools);
  const outDir = parsed.out === null ? join(repoRoot, "tmp", "hermes") : resolve(parsed.out);
  const fixtures = loadFixtures();
  process.stdout.write(`fixtures: ${fixtures.entries.length} files\n`);

  const entry = writeSources(outDir, fixtures);
  const nodeBundle = await bundle(tools.esbuild, entry, join(outDir, "on-node.mjs"), false);
  const builtForVM = await bundle(tools.esbuild, entry, join(outDir, "on-vm.js"), true);
  const vmBundle = join(outDir, "on-vm-lowered.js");
  writeFileSync(vmBundle, lower(tools.babel, tools.classes, readFileSync(builtForVM, "utf8")));

  const vmText = readFileSync(vmBundle, "utf8");
  const found = HOST_MODULE_PATTERN.exec(vmText);
  process.stdout.write(`host-module check on the VM bundle: ${HOST_MODULE_PATTERN}\n`);
  if (found !== null) {
    process.stderr.write(`the bundle carries a host module specifier: ${found[0]}\n`);
    process.exit(1);
  }
  process.stdout.write("host-module check: no match, so the bundle reaches no host module\n");

  const version = execFileSync(tools.vm, ["--version"], { encoding: "utf8" });
  process.stdout.write(`the VM answers:\n${version}`);
  // The command is printed with the bundle named relative to the repository,
  // so that what a reader is asked to compare against is the same text
  // wherever the checkout and the tool directory happen to sit.
  process.stdout.write(`the run: hermes -w ${relative(repoRoot, vmBundle)}\n`);

  const vmOut = execFileSync(tools.vm, ["-w", vmBundle], { encoding: "utf8", maxBuffer: 1 << 28 });
  const nodeOut = execFileSync(process.execPath, [nodeBundle], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });

  const vmResults = readResults(vmOut, "the VM");
  const nodeResults = readResults(nodeOut, "the server runtime");
  if (vmResults.length !== nodeResults.length) {
    process.stderr.write(
      `the server runtime reported ${nodeResults.length} scenarios and the VM ${vmResults.length}\n`,
    );
    process.exit(1);
  }

  let differing = 0;
  const rows = [];
  for (let index = 0; index < nodeResults.length; index += 1) {
    const node = nodeResults[index];
    const vm = vmResults[index];
    const differences = logDifferences(node, vm);
    const row = {
      scenario: node.scenario,
      node_events: node.events.length,
      vm_events: vm.events.length,
      node_transitions: count(node, "snapshot"),
      vm_transitions: count(vm, "snapshot"),
      requests: count(node, "request"),
      differences: differences.length,
    };
    process.stdout.write(
      `${row.scenario}: ${row.node_events} events and ${row.node_transitions} transitions on the server runtime, ${row.vm_events} and ${row.vm_transitions} on the VM, ${row.differences} differences\n`,
    );
    for (const difference of differences) process.stdout.write(`  ${difference}\n`);
    rows.push(row);
    if (differences.length > 0) differing += 1;
  }

  if (parsed.record !== null) {
    const vm = vmVersion(version);
    const record = {
      date: localDate(),
      vm_release: vm.release,
      bytecode_version: vm.bytecode,
      bundler: `esbuild ${tools.versions.esbuild}`,
      class_transform: `@babel/plugin-transform-classes ${tools.versions.classes}`,
      inputs_hash: inputsHash(),
      scenarios: rows,
    };
    writeFileSync(resolve(parsed.record), `${JSON.stringify(record, null, 2)}\n`, "utf8");
    process.stdout.write(`the record: ${relative(repoRoot, resolve(parsed.record))}\n`);
  }
  if (differing > 0) {
    process.stderr.write(
      `${differing} of ${nodeResults.length} scenarios differ; each difference above is a finding\n`,
    );
    process.exit(1);
  }
  process.stdout.write("every scenario agrees, event for event\n");
}

await main();
