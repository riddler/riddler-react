// The four documents the built-in transport sends are checked against
// riddler_graphql's schema definition as vendored at its release tag: each
// parses, validates, names its root field and no root type, takes the
// optional `supports` variable and passes it on, and selects every field of
// every type it reaches - `__typename` and the three answer types, the
// payload, the finding and the objects inside them - so that an answer fills
// the core's envelope whole. `graphql` is a development dependency, used here
// and nowhere under src/.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildSchema,
  type FragmentDefinitionNode,
  type GraphQLCompositeType,
  type GraphQLField,
  type GraphQLSchema,
  getNamedType,
  isObjectType,
  isUnionType,
  Kind,
  type OperationDefinitionNode,
  parse,
  print,
  type SelectionSetNode,
  validate,
  visit,
} from "graphql";
import { describe, expect, it } from "vitest";
import {
  goBackDocument,
  journeyDocument,
  startJourneyDocument,
  submitJourneyDocument,
} from "../src/core/graphql-documents.js";

const schemaFile = fileURLToPath(
  new URL("../vendor/riddler_graphql/riddler_graphql.graphql", import.meta.url),
);
const schema = buildSchema(readFileSync(schemaFile, "utf8"));

const documents = [
  { name: "journey", root: "query", field: "journey", text: journeyDocument },
  { name: "startJourney", root: "mutation", field: "startJourney", text: startJourneyDocument },
  { name: "submitJourney", root: "mutation", field: "submitJourney", text: submitJourneyDocument },
  { name: "goBack", root: "mutation", field: "goBack", text: goBackDocument },
] as const;

type Fragments = Map<string, FragmentDefinitionNode>;

/**
 * The selections that apply to `type` in a selection set: its own fields,
 * and those of every fragment spread or inline fragment on that type, by
 * field name. Fragments on another type are returned beside them by type.
 */
function collect(
  set: SelectionSetNode,
  type: string,
  fragments: Fragments,
  fields: Map<string, SelectionSetNode | undefined>,
  members: Map<string, SelectionSetNode[]>,
): void {
  for (const selection of set.selections) {
    if (selection.kind === Kind.FIELD) {
      fields.set(selection.name.value, selection.selectionSet);
      continue;
    }
    const [on, inner] =
      selection.kind === Kind.INLINE_FRAGMENT
        ? [selection.typeCondition?.name.value ?? type, selection.selectionSet]
        : (() => {
            const fragment = fragments.get(selection.name.value);
            if (!fragment) throw new Error(`no fragment named ${selection.name.value}`);
            return [fragment.typeCondition.name.value, fragment.selectionSet] as const;
          })();
    if (on === type) {
      collect(inner, type, fragments, fields, members);
    } else {
      members.set(on, [...(members.get(on) ?? []), inner]);
    }
  }
}

/** Every type the selection reaches whose fields it does not select whole. */
function incomplete(
  set: SelectionSetNode,
  type: GraphQLCompositeType,
  fragments: Fragments,
  path: string,
): string[] {
  const fields = new Map<string, SelectionSetNode | undefined>();
  const members = new Map<string, SelectionSetNode[]>();
  collect(set, type.name, fragments, fields, members);

  if (isUnionType(type)) {
    const problems = fields.has("__typename") ? [] : [`${path} does not select __typename`];
    for (const member of type.getTypes()) {
      const sets = members.get(member.name);
      if (!sets) {
        problems.push(`${path} selects nothing of ${member.name}`);
        continue;
      }
      const merged: SelectionSetNode = {
        kind: Kind.SELECTION_SET,
        selections: sets.flatMap((s) => s.selections),
      };
      problems.push(...incomplete(merged, member, fragments, `${path} on ${member.name}`));
    }
    return problems;
  }

  if (!isObjectType(type)) return [`${path} reaches ${type.name}, which is not checked`];
  const problems: string[] = [];
  for (const field of Object.values(type.getFields()) as GraphQLField<unknown, unknown>[]) {
    if (!fields.has(field.name)) {
      problems.push(`${path}.${field.name} is not selected`);
      continue;
    }
    const named = getNamedType(field.type);
    const inner = fields.get(field.name);
    if (inner && (isObjectType(named) || isUnionType(named))) {
      problems.push(...incomplete(inner, named, fragments, `${path}.${field.name}`));
    }
  }
  return problems;
}

function check(text: string, against: GraphQLSchema) {
  const document = parse(text);
  const operations = document.definitions.filter(
    (d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION,
  );
  const fragments: Fragments = new Map(
    document.definitions
      .filter((d): d is FragmentDefinitionNode => d.kind === Kind.FRAGMENT_DEFINITION)
      .map((d) => [d.name.value, d]),
  );
  return { document, operations, fragments, errors: validate(against, document) };
}

describe("the GraphQL documents", () => {
  for (const { name, root, field, text } of documents) {
    describe(name, () => {
      it("parses and validates against the vendored schema definition", () => {
        const { errors, operations } = check(text, schema);
        expect(errors.map((e) => e.message)).toEqual([]);
        expect(operations).toHaveLength(1);
        expect(operations[0]?.operation).toBe(root);
      });

      it("names its root field and no root type", () => {
        const { operations } = check(text, schema);
        const selections = operations[0]?.selectionSet.selections ?? [];
        expect(selections.map((s) => (s.kind === Kind.FIELD ? s.name.value : s.kind))).toEqual([
          field,
        ]);
        for (const rootType of [schema.getQueryType(), schema.getMutationType()]) {
          expect(text).not.toContain(rootType?.name);
        }
      });

      it("takes the optional supports variable and passes it on", () => {
        const { operations } = check(text, schema);
        const operation = operations[0];
        const supports = operation?.variableDefinitions?.find(
          (v) => v.variable.name.value === "supports",
        );
        expect(supports && print(supports.type)).toBe("[String!]");
        const rootField = operation?.selectionSet.selections[0];
        const argument =
          rootField?.kind === Kind.FIELD
            ? rootField.arguments?.find((a) => a.name.value === "supports")
            : undefined;
        expect(argument && print(argument.value)).toBe("$supports");
      });

      it("passes every argument its root field declares, through a variable of that type", () => {
        const { operations } = check(text, schema);
        const operation = operations[0];
        const rootType = root === "query" ? schema.getQueryType() : schema.getMutationType();
        const declared = rootType?.getFields()[field]?.args ?? [];
        const rootField = operation?.selectionSet.selections[0];
        const passed =
          rootField?.kind === Kind.FIELD
            ? (rootField.arguments ?? []).map((a) => [a.name.value, print(a.value)])
            : [];
        expect(passed).toEqual(declared.map((a) => [a.name, `$${a.name}`]));
        const variables = (operation?.variableDefinitions ?? []).map((v) => [
          v.variable.name.value,
          print(v.type),
        ]);
        expect(variables).toEqual(declared.map((a) => [a.name, a.type.toString()]));
      });

      it("selects every field by its own name, with no alias and no directive", () => {
        const found: string[] = [];
        visit(parse(text), {
          Field(node) {
            if (node.alias) found.push(`alias ${node.alias.value}`);
          },
          Directive(node) {
            found.push(`directive @${node.name.value}`);
          },
        });
        expect(found).toEqual([]);
      });

      it("selects every field of every type it reaches", () => {
        const { operations, fragments } = check(text, schema);
        const rootType = root === "query" ? schema.getQueryType() : schema.getMutationType();
        const rootField = operations[0]?.selectionSet.selections[0];
        if (rootField?.kind !== Kind.FIELD || !rootField.selectionSet || !rootType) {
          throw new Error(`${name} has no root field with a selection`);
        }
        const returns = getNamedType(rootType.getFields()[field]?.type);
        if (!(isObjectType(returns) || isUnionType(returns))) {
          throw new Error(`${field} does not answer an object or a union`);
        }
        expect(incomplete(rootField.selectionSet, returns, fragments, field)).toEqual([]);
      });
    });
  }

  /** What the completeness walk reports for the read with one edit made to it. */
  function readWith(from: string, to: string): string[] {
    const text = journeyDocument.replace(from, to);
    expect(text).not.toBe(journeyDocument);
    const { operations, fragments, errors } = check(text, schema);
    expect(errors).toEqual([]);
    const rootField = operations[0]?.selectionSet.selections[0];
    if (rootField?.kind !== Kind.FIELD || !rootField.selectionSet) throw new Error("no root field");
    const answer = schema.getType("JourneyAnswer");
    if (!isUnionType(answer)) throw new Error("JourneyAnswer is not a union");
    return incomplete(rootField.selectionSet, answer, fragments, "journey");
  }

  it("reports a field a document leaves out", () => {
    expect(readWith("    hash\n", "")).toEqual(["journey on JourneyScreen.hash is not selected"]);
  });

  it("reports an object a document leaves out", () => {
    expect(readWith("    progress {\n      step\n      of\n    }\n", "")).toEqual([
      "journey on JourneyScreen.progress is not selected",
    ]);
  });

  it("reports __typename left out", () => {
    expect(readWith("  __typename\n", "")).toEqual(["journey does not select __typename"]);
  });

  it("reports a member of the answer union left out", () => {
    expect(readWith("  ... on JourneyWaiting {\n    reason\n    retryAfterMs\n  }\n", "")).toEqual([
      "journey selects nothing of JourneyWaiting",
    ]);
  });
});
