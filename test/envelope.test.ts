// The core's envelope types are written by hand, in GraphQL's spelling, and
// this test holds them to riddler_graphql's schema definition as vendored at
// its release tag: field by field (the same names, no more and no fewer) and
// null by null (a field the file declares nullable is `| null`, one it
// declares non-null is not, and none is optional). The types are read with
// the TypeScript compiler, so what is checked is what a host compiles against.

import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildSchema,
  type GraphQLInputType,
  type GraphQLOutputType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isObjectType,
  isScalarType,
  isUnionType,
} from "graphql";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const envelopeFile = join(packageRoot, "src/core/envelope.ts");
const schema = buildSchema(
  readFileSync(join(packageRoot, "vendor/riddler_graphql/riddler_graphql.graphql"), "utf8"),
);

/** Each envelope type and the type of the schema definition it mirrors. */
const mirrors = {
  JourneyScopeInput: "JourneyScopeInput",
  JourneyFinding: "JourneyFinding",
  JourneyAnswer: "JourneyAnswer",
  JourneyPayload: "JourneyPayload",
} as const;

type GraphQLType = GraphQLInputType | GraphQLOutputType;

/** Every way the envelope in `file` differs from the schema definition. */
function differences(file: string): Record<string, string[]> {
  const program = ts.createProgram([file], {
    strict: true,
    exactOptionalPropertyTypes: true,
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length > 0) {
    throw new Error(ts.formatDiagnostics(diagnostics, ts.createCompilerHost({})));
  }
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const module = source && checker.getSymbolAtLocation(source);
  if (!module) throw new Error(`${file} is not a module`);
  const exports = new Map(checker.getExportsOfModule(module).map((s) => [s.name, s]));

  const has = (type: ts.Type, flag: ts.TypeFlags) =>
    (type.flags & flag) !== 0 || (type.isUnion() && type.types.some((t) => (t.flags & flag) !== 0));

  function compare(type: ts.Type, expected: GraphQLType, path: string, problems: string[]): void {
    if (has(type, ts.TypeFlags.Undefined)) problems.push(`${path} may be undefined`);
    const anything = (type.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.Any)) !== 0;
    const nullable = anything || has(type, ts.TypeFlags.Null);
    if (isNonNullType(expected)) {
      if (nullable) problems.push(`${path} is nullable here and non-null in the schema`);
      compareNamed(checker.getNonNullableType(type), expected.ofType, path, problems, anything);
      return;
    }
    if (!nullable) problems.push(`${path} is non-null here and nullable in the schema`);
    compareNamed(checker.getNonNullableType(type), expected, path, problems, anything);
  }

  function compareNamed(
    type: ts.Type,
    expected: GraphQLType,
    path: string,
    problems: string[],
    anything: boolean,
  ): void {
    if (isScalarType(expected)) {
      const flag = {
        String: ts.TypeFlags.StringLike,
        ID: ts.TypeFlags.StringLike,
        Int: ts.TypeFlags.NumberLike,
        Float: ts.TypeFlags.NumberLike,
        Boolean: ts.TypeFlags.BooleanLike,
      }[expected.name];
      // RiddlerJSON carries any JSON value, so any type is taken for it.
      if (flag === undefined) return;
      const members = type.isUnion() ? type.types : [type];
      if (anything || !members.every((t) => (t.flags & flag) !== 0)) {
        problems.push(`${path} is ${checker.typeToString(type)}, not ${expected.name}`);
      }
      return;
    }
    if (isListType(expected)) {
      if (!checker.isArrayType(type)) {
        problems.push(`${path} is ${checker.typeToString(type)}, not a list`);
        return;
      }
      const [item] = checker.getTypeArguments(type as ts.TypeReference);
      if (item) compare(item, expected.ofType, `${path}[]`, problems);
      return;
    }
    if (isUnionType(expected)) {
      const members = type.isUnion() ? type.types : [type];
      const byName = new Map<string, ts.Type>();
      for (const member of members) {
        const typename = member.getProperty("__typename");
        const literal = typename && checker.getTypeOfSymbol(typename);
        if (!literal?.isStringLiteral()) {
          problems.push(`${path} has a member with no literal __typename`);
          continue;
        }
        byName.set(literal.value, member);
      }
      for (const name of byName.keys()) {
        if (!expected.getTypes().some((t) => t.name === name)) {
          problems.push(`${path} has a member ${name} the schema's union does not`);
        }
      }
      for (const member of expected.getTypes()) {
        const found = byName.get(member.name);
        if (found) {
          compareFields(member, found, `${path} on ${member.name}`, problems);
        } else {
          problems.push(`${path} has no member ${member.name}`);
        }
      }
      return;
    }
    if (isObjectType(expected) || isInputObjectType(expected)) {
      compareFields(expected, type, path, problems);
      return;
    }
    problems.push(`${path} is ${expected.toString()}, which is not checked`);
  }

  function compareFields(
    expected: { getFields(): Record<string, { name: string; type: GraphQLType }> },
    type: ts.Type,
    path: string,
    problems: string[],
  ): void {
    const fields = expected.getFields();
    const properties = checker.getPropertiesOfType(type).filter((p) => p.name !== "__typename");
    for (const property of properties) {
      const field = fields[property.name];
      if (!field) {
        problems.push(`${path}.${property.name} is not in the schema`);
        continue;
      }
      if (property.flags & ts.SymbolFlags.Optional) {
        problems.push(`${path}.${property.name} is optional`);
      }
      compare(checker.getTypeOfSymbol(property), field.type, `${path}.${property.name}`, problems);
    }
    for (const name of Object.keys(fields)) {
      if (!properties.some((p) => p.name === name)) {
        problems.push(`${path}.${name} is missing`);
      }
    }
  }

  const result: Record<string, string[]> = {};
  for (const [name, mirrored] of Object.entries(mirrors)) {
    const symbol = exports.get(name);
    const expected = schema.getType(mirrored);
    if (!symbol) throw new Error(`${file} exports no ${name}`);
    if (!expected) throw new Error(`the schema definition has no ${mirrored}`);
    const problems: string[] = [];
    compareNamed(checker.getDeclaredTypeOfSymbol(symbol), expected, name, problems, false);
    result[name] = problems;
  }
  return result;
}

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway copy of the envelope with one edit made to it. */
function edited(from: string, to: string): string {
  const dir = mkdtempSync(join(tmpdir(), "riddler-react-envelope-"));
  made.push(dir);
  copyFileSync(
    join(packageRoot, "src/core/elements.generated.ts"),
    join(dir, "elements.generated.ts"),
  );
  const text = readFileSync(envelopeFile, "utf8");
  expect(text).toContain(from);
  const file = join(dir, "envelope.ts");
  writeFileSync(file, text.replace(from, to));
  return file;
}

describe("the envelope", () => {
  const found = differences(envelopeFile);
  for (const name of Object.keys(mirrors)) {
    it(`${name} matches the schema definition field by field and null by null`, () => {
      expect(found[name]).toEqual([]);
    });
  }

  it("reports a nullable field written non-null", () => {
    const file = edited("elementKey: string | null;", "elementKey: string;");
    expect(differences(file).JourneyFinding).toEqual([
      "JourneyFinding.elementKey is non-null here and nullable in the schema",
    ]);
  });

  it("reports a non-null field written nullable", () => {
    const file = edited("back: boolean }", "back: boolean | null }");
    expect(differences(file).JourneyAnswer).toEqual([
      "JourneyAnswer on JourneyScreen.moves.back is nullable here and non-null in the schema",
    ]);
  });

  it("reports a field missing, a field added and a field made optional", () => {
    const file = edited(
      "reason: string | null; retryAfterMs: number | null }",
      "reason?: string | null; retryAfterMsx: number | null }",
    );
    expect(differences(file).JourneyAnswer).toEqual([
      "JourneyAnswer on JourneyWaiting.reason is optional",
      "JourneyAnswer on JourneyWaiting.reason may be undefined",
      "JourneyAnswer on JourneyWaiting.retryAfterMsx is not in the schema",
      "JourneyAnswer on JourneyWaiting.retryAfterMs is missing",
    ]);
  });

  it("reports a field of the wrong scalar", () => {
    const file = edited("step: number;", "step: string;");
    expect(differences(file).JourneyAnswer).toEqual([
      "JourneyAnswer on JourneyScreen.progress.step is string, not Int",
    ]);
  });
});
