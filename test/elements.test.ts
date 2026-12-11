// The element types are generated from riddler's presented-answer schema at
// the vendored tag. This suite holds two things: that the generator reads the
// schema's element arms and nothing it does not understand, and that the
// committed types say what the schema says - the twelve types, riddler's
// spelling, the fields each requires, and the tree a group and a row make.
//
// The type assertions run in the typecheck stage; `expectTypeOf` does nothing
// at run time, so each one is a compile-time claim about the committed file.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, expectTypeOf, it } from "vitest";
import { elementArms, renderElementTypes } from "../scripts/lib/element-types.mjs";
import type { HostElements, JourneyElement, RiddlerElement } from "../src/core/index.js";

const schemaPath = fileURLToPath(
  new URL("../vendor/riddler/presented-answer.schema.json", import.meta.url),
);
const source = { file: "schema.json", repository: "repository", tag: "tag", commit: "commit" };

interface Arm {
  if: { properties: Record<string, unknown>; required: string[]; [keyword: string]: unknown };
  then: { properties: Record<string, unknown>; required: string[]; [keyword: string]: unknown };
  [keyword: string]: unknown;
}

interface ElementDefinition {
  allOf?: Arm[];
  properties: Record<string, unknown>;
}

/** The vendored schema, parsed afresh, typed as far as these tests change it. */
interface Schema {
  definitions: { element?: ElementDefinition };
}

function vendoredSchema(): Schema {
  return JSON.parse(readFileSync(schemaPath, "utf8"));
}

function element(schema: Schema): ElementDefinition {
  const found = schema.definitions.element;
  if (found === undefined) throw new Error("the vendored schema has no element definition");
  return found;
}

function arms(schema: Schema): Arm[] {
  const found = element(schema).allOf;
  if (found === undefined) throw new Error("the vendored schema has no element arms");
  return found;
}

function heading(schema: Schema): Arm {
  const found = arms(schema)[0];
  if (found === undefined) throw new Error("the vendored schema has no first arm");
  return found;
}

type Of<T extends RiddlerElement["type"]> = Extract<RiddlerElement, { type: T }>;

describe("the generator", () => {
  it("reads one arm per element type riddler enumerates at the vendored tag", () => {
    expect(elementArms(vendoredSchema()).map((arm) => arm.type)).toEqual([
      "heading",
      "text",
      "image",
      "divider",
      "link",
      "text_question",
      "choice_question",
      "boolean_question",
      "secret_question",
      "button",
      "group",
      "row",
    ]);
  });

  it("writes a member for each arm, the open member last", () => {
    const text = renderElementTypes(vendoredSchema(), source);
    for (const arm of elementArms(vendoredSchema())) {
      expect(text).toContain(`type: ${JSON.stringify(arm.type)};`);
    }
    expect(text).toContain("{ type: string; key?: string; [field: string]: unknown }");
    expect(text.indexOf("HostElements[keyof HostElements]")).toBeLessThan(
      text.indexOf("[field: string]: unknown"),
    );
  });

  it("writes a container's elements as the same union, so the type is recursive", () => {
    const text = renderElementTypes(vendoredSchema(), source);
    expect(text.match(/elements: JourneyElement\[\];/g)).toHaveLength(2);
  });

  it("writes a different file when a vendored property changes", () => {
    const changed = vendoredSchema();
    heading(changed).then.properties.level = { type: "string" };
    expect(renderElementTypes(changed, source)).not.toEqual(
      renderElementTypes(vendoredSchema(), source),
    );
  });

  it("writes a new arm as a new member", () => {
    const changed = vendoredSchema();
    const arm = structuredClone(heading(changed));
    arm.if.properties.type = { const: "loan_card" };
    arm.then.properties = { title: { type: "string" } };
    arm.then.required = ["key", "title"];
    arms(changed).push(arm);
    const text = renderElementTypes(changed, source);
    expect(text).toContain('type: "loan_card";');
    expect(text).toMatch(/type: "loan_card";\n {2}key: string;/);
  });

  it("names the vendored source in the file's header", () => {
    const text = renderElementTypes(vendoredSchema(), {
      file: "vendor/riddler/presented-answer.schema.json",
      repository: "https://github.com/riddler/riddler-ex",
      tag: "v0.10.0",
      commit: "e3a656ac5cb3b78a436a580414ee65716109b223",
    });
    expect(text).toContain("// vendor/riddler/presented-answer.schema.json,");
    expect(text).toContain("// vendored from https://github.com/riddler/riddler-ex at v0.10.0");
    expect(text).toContain("// (e3a656ac5cb3b78a436a580414ee65716109b223).");
  });

  describe("refuses what it cannot read rather than typing less than the schema", () => {
    const cases: [string, (schema: Schema) => void, RegExp][] = [
      [
        "no element definition",
        (s) => {
          delete s.definitions.element;
        },
        /no element definition/,
      ],
      [
        "no arms",
        (s) => {
          delete element(s).allOf;
        },
        /no allOf of arms/,
      ],
      [
        "an arm with an else",
        (s) => {
          heading(s).else = {};
        },
        /an arm of the keys else,if,then/,
      ],
      [
        "an arm whose if is not one const on type",
        (s) => {
          heading(s).if.properties.type = { enum: ["heading"] };
        },
        /not one const on type/,
      ],
      [
        "two arms for one type",
        (s) => {
          arms(s).push(heading(s));
        },
        /heading has two arms/,
      ],
      [
        "a then keyword it does not read",
        (s) => {
          heading(s).then.oneOf = [];
        },
        /the keyword oneOf is not read/,
      ],
      [
        "a combinator inside a field",
        (s) => {
          heading(s).then.properties.text = { anyOf: [] };
        },
        /element heading\.text: the keyword anyOf is not read/,
      ],
      [
        "a reference to another definition",
        (s) => {
          heading(s).then.properties.text = { $ref: "#/definitions/moves" };
        },
        /a reference to #\/definitions\/moves is not read/,
      ],
      [
        "a type it does not know",
        (s) => {
          heading(s).then.properties.text = { type: "tuple" };
        },
        /the type tuple is not read/,
      ],
      [
        "a required field with no schema",
        (s) => {
          heading(s).then.required.push("subtitle");
        },
        /the required field subtitle has no schema/,
      ],
      [
        "an enum value that is not a scalar",
        (s) => {
          heading(s).then.properties.text = { enum: [{}] };
        },
        /a const or enum value of kind object is not read/,
      ],
      [
        "a discriminant that is not a string",
        (s) => {
          element(s).properties.type = { type: "integer" };
        },
        /the discriminant is not a string/,
      ],
      [
        "a keyword on the element definition it does not read",
        (s) => {
          (element(s) as unknown as Record<string, unknown>).additionalProperties = false;
        },
        /definitions\.element: the keyword additionalProperties is not read/,
      ],
      [
        "a second key under an arm's if",
        (s) => {
          heading(s).if.type = "object";
        },
        /not one const on type/,
      ],
      [
        "a second property under an arm's if",
        (s) => {
          heading(s).if.properties.level = { const: 1 };
        },
        /not one const on type/,
      ],
      [
        "a second required name under an arm's if",
        (s) => {
          heading(s).if.required.push("level");
        },
        /not one const on type/,
      ],
      [
        "a not that forbids a field the type names",
        (s) => {
          heading(s).then.not = { required: ["text"] };
        },
        /then\.not: only a not of fields left unnamed is read/,
      ],
      [
        "a not of another shape",
        (s) => {
          heading(s).then.not = { anyOf: [] };
        },
        /then\.not: only a not of fields left unnamed is read/,
      ],
      [
        "a nested object's required field with no schema",
        (s) => {
          heading(s).then.properties.text = {
            type: "object",
            properties: { branch: { type: "string" } },
            required: ["copy"],
          };
        },
        /element heading\.text: the required field copy has no schema/,
      ],
    ];
    it.each(cases)("%s", (_name, change, message) => {
      const schema = vendoredSchema();
      change(schema);
      expect(() => renderElementTypes(schema, source)).toThrow(message);
    });
  });

  it("types the scalar shapes it reads", () => {
    const schema = vendoredSchema();
    heading(schema).then.properties = {
      ...heading(schema).then.properties,
      nullable: { type: ["string", "null"] },
      flag: { const: true },
      list: { type: "array" },
      either: { type: "array", items: { enum: ["a", "b"] } },
      "branch-code": { type: "string" },
      loan: {
        type: "object",
        properties: { copy: { type: "string" }, due: { type: "integer" } },
        required: ["copy"],
      },
      holds: { type: "object", additionalProperties: { type: "integer" } },
      extra: { type: "object" },
    };
    const text = renderElementTypes(schema, source);
    expect(text).toContain("nullable?: string | null;");
    expect(text).toContain("flag?: true;");
    expect(text).toContain("list?: unknown[];");
    expect(text).toContain('either?: ("a" | "b")[];');
    expect(text).toContain('"branch-code"?: string;');
    expect(text).toMatch(/loan\?: \{\n {2}copy: string;\n {2}due\?: number;\n\};/);
    expect(text).toContain("holds?: Record<string, number>;");
    expect(text).toContain("extra?: Record<string, unknown>;");
  });
});

describe("the committed element types", () => {
  it("discriminate on riddler's twelve types", () => {
    expectTypeOf<RiddlerElement["type"]>().toEqualTypeOf<
      | "heading"
      | "text"
      | "image"
      | "divider"
      | "link"
      | "text_question"
      | "choice_question"
      | "boolean_question"
      | "secret_question"
      | "button"
      | "group"
      | "row"
    >();
  });

  it("keep riddler's spelling", () => {
    expectTypeOf<Of<"choice_question">["answer_options"]>().toEqualTypeOf<
      { description?: string; label: string; value: string }[]
    >();
    expectTypeOf<Of<"heading">["accessible_label"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<Of<"choice_question">["select"]>().toEqualTypeOf<"one" | "many">();
  });

  it("carry a required key and a row child's optional weight on every type", () => {
    // An indexed access over the whole union fails to compile when one member
    // lacks the field, so each line holds for all twelve types.
    expectTypeOf<RiddlerElement["key"]>().toEqualTypeOf<string>();
    expectTypeOf<RiddlerElement["weight"]>().toEqualTypeOf<number | undefined>();
  });

  it("type each field the schema names, with its optionality", () => {
    expectTypeOf<Of<"heading">["level"]>().toEqualTypeOf<number>();
    expectTypeOf<Of<"heading">["text"]>().toEqualTypeOf<string>();
    expectTypeOf<Of<"text">["style"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<Of<"image">["src"]>().toEqualTypeOf<string>();
    expectTypeOf<Of<"image">["alt"]>().toEqualTypeOf<string>();
    expectTypeOf<Of<"link">["href"]>().toEqualTypeOf<string>();
    expectTypeOf<Of<"text_question">["format"]>().toEqualTypeOf<
      | "email"
      | "phone"
      | "pattern"
      | "integer"
      | "number"
      | "date"
      | "time"
      | "datetime"
      | undefined
    >();
    expectTypeOf<Of<"text_question">["max"]>().toEqualTypeOf<unknown>();
    expectTypeOf<Of<"text_question">["step"]>().toEqualTypeOf<number | undefined>();
    expectTypeOf<Of<"text_question">["messages"]>().toEqualTypeOf<
      Record<string, string> | undefined
    >();
    expectTypeOf<Of<"choice_question">["max_selections"]>().toEqualTypeOf<number | undefined>();
    expectTypeOf<Of<"choice_question">>().not.toHaveProperty("answer_options_from");
    expectTypeOf<Of<"button">["outcome"]>().toEqualTypeOf<string>();
    expectTypeOf<Of<"button">["writes"]>().toEqualTypeOf<Record<string, unknown> | undefined>();
    expectTypeOf<Of<"row">["align"]>().toEqualTypeOf<
      "start" | "center" | "end" | "stretch" | undefined
    >();
    expectTypeOf<Of<"row">["justify"]>().toEqualTypeOf<
      "start" | "center" | "end" | "space_between" | undefined
    >();
    expectTypeOf<Of<"group">["title"]>().toEqualTypeOf<string | undefined>();
  });

  it("give a secret question no value", () => {
    expectTypeOf<Of<"secret_question">>().not.toHaveProperty("value");
    expectTypeOf<Of<"secret_question">["held"]>().toEqualTypeOf<boolean>();
  });

  it("nest the same union inside a group and a row", () => {
    expectTypeOf<Of<"group">["elements"]>().toEqualTypeOf<JourneyElement[]>();
    expectTypeOf<Of<"row">["elements"]>().toEqualTypeOf<JourneyElement[]>();
  });

  it("leave a host's element types empty until a host adds them", () => {
    expectTypeOf<HostElements[keyof HostElements]>().toBeNever();
  });

  it("hold a patron registration screen as a tree of riddler's types", () => {
    const elements: RiddlerElement[] = [
      { type: "heading", key: "welcome", level: 1, text: "Register as a patron" },
      {
        type: "group",
        key: "contact",
        title: "How we reach you",
        elements: [
          { type: "text_question", key: "email", label: "Email", format: "email", required: true },
          {
            type: "row",
            key: "names",
            justify: "space_between",
            elements: [
              { type: "text_question", key: "given_name", label: "Given name", weight: 1 },
              { type: "text_question", key: "family_name", label: "Family name", weight: 2 },
            ],
          },
        ],
      },
      {
        type: "choice_question",
        key: "home_branch",
        label: "Home branch",
        select: "one",
        answer_options: [{ value: "central", label: "Central library" }],
      },
      { type: "secret_question", key: "pin", label: "Choose a PIN", held: false },
      { type: "button", key: "register", label: "Register", outcome: "registered" },
    ];
    expectTypeOf(elements).toEqualTypeOf<RiddlerElement[]>();

    // A type the union does not enumerate is a JourneyElement, at any depth.
    const withUnknown: JourneyElement[] = [
      { type: "row", key: "card", elements: [{ type: "loan_card", key: "card", due: 14 }] },
    ];
    expectTypeOf(withUnknown).toEqualTypeOf<JourneyElement[]>();

    const known: RiddlerElement[] = [
      // @ts-expect-error a heading requires its text
      { type: "heading", key: "welcome", level: 1 },
      // @ts-expect-error the field is answer_options, in riddler's spelling
      { type: "choice_question", key: "b", label: "Branch", select: "one", answerOptions: [] },
      // @ts-expect-error a secret question carries no value
      { type: "secret_question", key: "pin", label: "PIN", held: true, value: "1234" },
      // @ts-expect-error select is one or many
      { type: "choice_question", key: "b", label: "Branch", select: "all", answer_options: [] },
    ];
    expectTypeOf(known).toEqualTypeOf<RiddlerElement[]>();
  });
});
