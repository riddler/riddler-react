// Every name each of the three entry points exports, values and types.
//
// The names are read by the TypeScript compiler from the entry's own source,
// `export *` followed, so a type, which leaves nothing at run time, is pinned
// as a value is; the values are read again from the loaded module. The lists
// are written out here on purpose: an export added or dropped is a change to
// the public surface, and it turns this red until the list says so too.

import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const pathOf = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const coreValues = ["JourneyError", "createJourneyMachine", "graphqlTransport"];
const coreTypes = [
  "HostElements",
  "JourneyAnswer",
  "JourneyElement",
  "JourneyFinding",
  "JourneyMachine",
  "JourneyMachineOptions",
  "JourneyPayload",
  "JourneyScopeInput",
  "JourneySnapshot",
  "JourneyStatus",
  "JourneyTransport",
  "PollingOptions",
  "Responses",
  "RiddlerElement",
];
const bindingValues = [...coreValues, "Journey", "defaultComponents", "useJourney", "useQuestion"];
const bindingTypes = [
  ...coreTypes,
  "ComponentMap",
  "ElementProps",
  "JourneyHandle",
  "UseJourneyOptions",
];

const entries = [
  { entry: "src/core/index.ts", values: coreValues, types: coreTypes },
  { entry: "src/react/index.ts", values: bindingValues, types: bindingTypes },
  { entry: "src/native/index.ts", values: bindingValues, types: bindingTypes },
];

const program = ts.createProgram(
  entries.map(({ entry }) => pathOf(entry)),
  {
    strict: true,
    exactOptionalPropertyTypes: true,
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  },
);
const checker = program.getTypeChecker();

/** The symbols `entry` exports, each alias followed to what it names. */
function exportsOf(entry: string): Map<string, ts.Symbol> {
  const source = program.getSourceFile(pathOf(entry));
  const module = source && checker.getSymbolAtLocation(source);
  if (!module) throw new Error(`${entry} is not a module`);
  return new Map(
    checker
      .getExportsOfModule(module)
      .map((symbol) => [
        symbol.name,
        symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol,
      ]),
  );
}

describe.each(entries)("$entry", ({ entry, values, types }) => {
  // Sabotage: dropping `createJourneyMachine` from the core's entry, or
  // exporting `pollDelay` or the type `PollScheduler` beside it, turns this
  // red for all three entries.
  it("exports these names and no other", () => {
    const found = [...exportsOf(entry)];
    const isValue = ([, symbol]: [string, ts.Symbol]) =>
      (symbol.flags & ts.SymbolFlags.Value) !== 0;
    const names = (list: [string, ts.Symbol][]) => list.map(([name]) => name).sort();
    expect(names(found.filter(isValue))).toEqual([...values].sort());
    expect(names(found.filter((one) => !isValue(one)))).toEqual([...types].sort());
  });

  it("holds the same values when it is loaded", async () => {
    const loaded = (await import(/* @vite-ignore */ pathOf(entry))) as object;
    expect(Object.keys(loaded).sort()).toEqual([...values].sort());
  });
});

describe("the polling options", () => {
  // Sabotage: a `scheduler` field on `PollingOptions` turns this red.
  it("are the three numbers, each optional, and name no scheduler", () => {
    const symbol = exportsOf("src/core/index.ts").get("PollingOptions");
    if (!symbol) throw new Error("the core exports no PollingOptions");
    const fields = checker.getDeclaredTypeOfSymbol(symbol).getProperties();
    expect(fields.map((field) => field.name).sort()).toEqual(["capMs", "floorMs", "nullHintMs"]);
    for (const field of fields) {
      expect(field.flags & ts.SymbolFlags.Optional, field.name).not.toBe(0);
      const type = checker.getTypeOfSymbol(field);
      expect(checker.typeToString(checker.getNonNullableType(type)), field.name).toBe("number");
    }
  });
});

describe.each(["src/react/index.ts", "src/native/index.ts"])("useQuestion from %s", (entry) => {
  // Sabotage: taking the internal store in place of the handle, or naming a
  // type of its own for what it answers, turns this red.
  it("takes the handle and an element, and answers a value and its setter", () => {
    const symbol = exportsOf(entry).get("useQuestion");
    if (!symbol) throw new Error(`${entry} exports no useQuestion`);
    const [signature, ...others] = checker.getTypeOfSymbol(symbol).getCallSignatures();
    if (!signature) throw new Error("useQuestion is not a function");
    expect(others).toEqual([]);
    expect(checker.signatureToString(signature)).toBe(
      "(handle: JourneyHandle, element: JourneyElement): { value: unknown; setValue(value: unknown): void; }",
    );
  });
});
