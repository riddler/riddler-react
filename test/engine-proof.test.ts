// The engine proof's record (`conformance/engine-proof.json`), its output
// (`conformance/engine-proof.txt`) and the README's Engines paragraph say the
// same thing about the same run, and the record covers every scenario the
// scenarios module lists. The run itself needs the Hermes tools and is a step
// taken by hand (`scripts/hermes-conformance.mjs`); this suite is what turns
// the gate red when the scenarios move on and the record does not, or when the
// README states a run the record does not hold.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scenarios } from "./engines/scenarios.js";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, root)), "utf8");

interface Row {
  scenario: string;
  node_events: number;
  vm_events: number;
  node_transitions: number;
  vm_transitions: number;
  requests: number;
  differences: number;
}

interface ProofRecord {
  date: string;
  vm_release: string;
  bytecode_version: number;
  bundler: string;
  class_transform: string;
  inputs_hash: string;
  scenarios: Row[];
}

const record = JSON.parse(read("conformance/engine-proof.json")) as ProofRecord;
const output = read("conformance/engine-proof.txt");
const readme = read("README.md");

describe("the engine proof's record", () => {
  // Sabotage: adding a scenario to the module without a new run turns this red.
  it("covers every scenario the module lists, in its order", () => {
    expect(record.scenarios.map((row) => row.scenario)).toEqual(scenarios.map((s) => s.name));
  });

  // Sabotage: a record of a run with any difference turns this red.
  it("records zero differences, and the same events on both engines", () => {
    for (const row of record.scenarios) {
      expect(row.differences, row.scenario).toBe(0);
      expect(row.vm_events, row.scenario).toBe(row.node_events);
      expect(row.vm_transitions, row.scenario).toBe(row.node_transitions);
      expect(row.node_transitions, row.scenario).toBeGreaterThan(0);
    }
  });

  it("names the VM, the tools and the inputs it measured", () => {
    expect(record.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(record.vm_release).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Number.isInteger(record.bytecode_version)).toBe(true);
    expect(record.bundler).toMatch(/^esbuild \d/);
    expect(record.class_transform).toMatch(/^@babel\/plugin-transform-classes \d/);
    expect(record.inputs_hash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  // Sabotage: committing the output of a different run from the record's
  // turns this red.
  it("is the run the kept output shows", () => {
    expect(output).toContain(`Hermes release version: ${record.vm_release}`);
    expect(output).toContain(`HBC bytecode version: ${record.bytecode_version}`);
    for (const row of record.scenarios) {
      expect(output).toContain(
        `${row.scenario}: ${row.node_events} events and ${row.node_transitions} transitions on the server runtime, ${row.vm_events} and ${row.vm_transitions} on the VM, ${row.differences} differences`,
      );
    }
    expect(output).toContain("every scenario agrees, event for event");
  });

  // Sabotage: a README that dates or names another run turns this red.
  it("is the run the README states, by date, release and file", () => {
    const paragraph = readme.replace(/\s+/g, " ");
    expect(paragraph).toContain(`The run of ${record.date} on Hermes release ${record.vm_release}`);
    expect(paragraph).toContain(`(bytecode version ${record.bytecode_version})`);
    expect(paragraph).toContain("zero differences in every scenario");
    expect(paragraph).toContain("conformance/engine-proof.json");
    expect(paragraph).toContain("conformance/engine-proof.txt");
  });
});
