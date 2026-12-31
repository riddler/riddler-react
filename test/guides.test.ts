// The guides under `docs/guides/` and the README hold no code that is not
// compiled. Every TypeScript sample in them is marked with the file it is
// kept in under `test/host-types/guides/` and is that file, byte for byte, so
// the typecheck script, which compiles that folder against the package's
// entry points, turns red when a sample stops compiling. The GraphQL documents
// the transport guide shows are the ones the built-in transport sends, the CSS
// the row guide shows names only the values riddler's schema gives a row, and
// every guide is linked from the README and links only to files that exist.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as packaged from "../src/core/graphql-documents.js";
import { pollingDefaults } from "../src/core/journey.js";
import * as shown from "./host-types/guides/journey-documents.js";

const root = new URL("../", import.meta.url);
const pathOf = (path: string) => fileURLToPath(new URL(path, root));
const read = (path: string) => readFileSync(pathOf(path), "utf8");
const exists = (path: string) => existsSync(pathOf(path));

const samplesDir = "test/host-types/guides/";
const guides = readdirSync(pathOf("docs/guides/"))
  .filter((name) => name.endsWith(".md"))
  .sort()
  .map((name) => `docs/guides/${name}`);
const documents = [...guides, "README.md"];

interface Fence {
  file: string;
  lang: string;
  body: string;
  sample: string | null;
}

/** Every fenced block of a Markdown file, with the sample marker just above it. */
function fencesOf(file: string): Fence[] {
  const text = read(file);
  const fences: Fence[] = [];
  const pattern = /(?:<!-- sample: ([\w.-]+) -->\n\n)?```(\w*)\n([\s\S]*?)```/g;
  for (const match of text.matchAll(pattern)) {
    fences.push({
      file,
      sample: match[1] ?? null,
      lang: match[2] ?? "",
      body: match[3] ?? "",
    });
  }
  return fences;
}

const fences = documents.flatMap(fencesOf);
const codeFences = fences.filter((fence) => ["ts", "tsx"].includes(fence.lang));

describe("the guides' samples", () => {
  it("finds the guides and their samples", () => {
    expect(guides.length).toBeGreaterThan(0);
    expect(codeFences.length).toBeGreaterThan(0);
  });

  // Sabotage: editing a sample in a guide and not in its file turns this red.
  it("is each the file it names, byte for byte", () => {
    for (const fence of codeFences) {
      expect(fence.sample, `${fence.file}: a ${fence.lang} block names no sample`).not.toBeNull();
      const file = `${samplesDir}${fence.sample}`;
      expect(exists(file), `${fence.file}: ${file}`).toBe(true);
      expect(fence.body, `${fence.file}: ${file}`).toBe(read(file));
      expect(fence.sample?.endsWith(`.${fence.lang}`), `${fence.file}: ${file}`).toBe(true);
    }
  });

  it("leaves no sample file unshown but the host's own code", () => {
    const named = new Set(codeFences.map((fence) => fence.sample));
    const files = readdirSync(pathOf(samplesDir)).filter((name) => !name.startsWith("support-"));
    expect(files.sort()).toEqual([...named].sort());
  });

  // Sabotage: a document the guide shows that drops a field the core reads
  // turns this red.
  it("shows the documents the built-in transport sends", () => {
    expect(shown.journeyDocument).toBe(packaged.journeyDocument);
    expect(shown.startJourneyDocument).toBe(packaged.startJourneyDocument);
    expect(shown.submitJourneyDocument).toBe(packaged.submitJourneyDocument);
    expect(shown.goBackDocument).toBe(packaged.goBackDocument);
  });
});

describe("the row guide's stylesheet", () => {
  const schema = JSON.parse(read("vendor/riddler/presented-answer.schema.json")) as unknown;

  /** The `enum` of every property named `name`, anywhere in the schema. */
  function enumsOf(node: unknown, name: string, found: Set<string>): Set<string> {
    if (Array.isArray(node)) {
      for (const item of node) enumsOf(item, name, found);
    } else if (typeof node === "object" && node !== null) {
      for (const [key, value] of Object.entries(node)) {
        const values = (value as { enum?: unknown }).enum;
        if (key === name && Array.isArray(values)) {
          for (const item of values) found.add(String(item));
        }
        enumsOf(value, name, found);
      }
    }
    return found;
  }

  it("selects only the align and justify values a row may carry", () => {
    const css = fences.filter((fence) => fence.lang === "css").map((fence) => fence.body);
    expect(css.length).toBeGreaterThan(0);
    for (const name of ["align", "justify"]) {
      const allowed = enumsOf(schema, name, new Set());
      expect(allowed.size, name).toBeGreaterThan(0);
      const used = [
        ...css.join("\n").matchAll(new RegExp(`data-riddler-${name}="([^"]+)"`, "g")),
      ].map((match) => match[1]);
      expect(used.length, name).toBeGreaterThan(0);
      for (const value of used) expect(allowed.has(value as string), `${name}=${value}`).toBe(true);
      for (const value of allowed) expect(used, `${name}=${value}`).toContain(value);
    }
  });
});

describe("the guides' polling numbers", () => {
  // Sabotage: a default changed in the core and not in a guide's table turns
  // this red.
  it("are the core's own names and defaults, in both bindings' guides", () => {
    for (const name of ["render-a-journey-in-react.md", "render-a-journey-in-react-native.md"]) {
      const rows = read(`docs/guides/${name}`).matchAll(/^\| `(\w+Ms)` \|.*\| (\d+) \|$/gm);
      const numbers = Object.fromEntries([...rows].map((row) => [row[1], Number(row[2])]));
      expect(numbers, name).toEqual(pollingDefaults);
    }
  });
});

describe("the guides' links", () => {
  it("are all reached from the README", () => {
    const readme = read("README.md");
    for (const guide of guides) expect(readme, guide).toContain(`](${guide})`);
  });

  // Sabotage: renaming a guide without its links turns this red.
  it("point at files that exist", () => {
    for (const file of documents) {
      const base = new URL(file, root);
      for (const match of read(file).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
        const target = match[1] as string;
        if (/^[a-z]+:/.test(target)) continue;
        const path = fileURLToPath(new URL(target, base));
        expect(existsSync(path), `${file}: ${target}`).toBe(true);
      }
    }
  });
});
