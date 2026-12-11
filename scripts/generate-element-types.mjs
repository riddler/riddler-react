// Writes, or checks, the element types generated from the vendored schema.
//
//   node scripts/generate-element-types.mjs           write src/core/elements.generated.ts
//   node scripts/generate-element-types.mjs --check   fail when the committed file differs
//
// The types are generated here and committed, so a host's build runs no
// generator. `--check` is the gate's `elements:check` stage: it renders the
// types from `vendor/riddler/presented-answer.schema.json` in memory, formats
// them as the lint stage would, and fails when the committed file is not
// byte-for-byte that text - after a re-vendor that was not regenerated, or
// after an edit by hand to the generated file.
//
// The text is formatted by the repository's own formatter, read from stdin, so
// the committed file is what `biome check` accepts and the comparison is not
// thrown by whitespace. The rendering itself is `scripts/lib/element-types.mjs`.
//
// This is development tooling: it is not in the package's `files` list and
// never ships.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderElementTypes } from "./lib/element-types.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const schemaFile = "vendor/riddler/presented-answer.schema.json";
const outputFile = "src/core/elements.generated.ts";

function die(message) {
  console.error(`elements: ${message}`);
  process.exit(1);
}

function sourceRecord() {
  const record = JSON.parse(readFileSync(join(packageRoot, "vendor/vendored.json"), "utf8"));
  const riddler = record.sources?.riddler;
  if (!riddler?.files?.some((file) => file.vendored === schemaFile)) {
    die(`vendor/vendored.json names no ${schemaFile}`);
  }
  return {
    file: schemaFile,
    repository: riddler.repository,
    tag: riddler.tag,
    commit: riddler.commit,
  };
}

function format(text) {
  const biome = join(packageRoot, "node_modules", ".bin", "biome");
  const run = spawnSync(biome, ["format", `--stdin-file-path=${outputFile}`], {
    cwd: packageRoot,
    input: text,
    encoding: "utf8",
  });
  if (run.status !== 0) {
    die(`the formatter refused the generated text: ${run.stderr || run.stdout}`);
  }
  return run.stdout;
}

const schema = JSON.parse(readFileSync(join(packageRoot, schemaFile), "utf8"));
let generated;
try {
  generated = format(renderElementTypes(schema, sourceRecord()));
} catch (error) {
  die(error instanceof Error ? error.message : String(error));
}

const target = join(packageRoot, outputFile);
if (process.argv.includes("--check")) {
  let committed = "";
  try {
    committed = readFileSync(target, "utf8");
  } catch {
    die(`${outputFile} is missing; run \`pnpm run elements:generate\``);
  }
  if (committed !== generated) {
    const a = committed.split("\n");
    const b = generated.split("\n");
    const line = a.findIndex((text, i) => text !== b[i]);
    const at = line === -1 ? Math.min(a.length, b.length) : line;
    console.error(`elements: FAIL ${outputFile} differs from what ${schemaFile} generates`);
    console.error(`elements: first difference at line ${at + 1}:`);
    console.error(`elements:   committed: ${a[at] ?? "(end of file)"}`);
    console.error(`elements:   generated: ${b[at] ?? "(end of file)"}`);
    die("regenerate with `pnpm run elements:generate`, or restore the vendored schema");
  }
  console.log(`elements: ok   ${outputFile} matches ${schemaFile}`);
} else {
  writeFileSync(target, generated);
  console.log(`elements: wrote ${outputFile}`);
}
