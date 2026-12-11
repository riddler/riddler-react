// Renders the element types from riddler's presented-answer schema, as
// TypeScript source text. Pure: it reads the parsed schema and returns a
// string, so the suite can run it on a changed copy of the schema as well as
// on the vendored one. `scripts/generate-element-types.mjs` is the command
// that writes or checks the committed file.
//
// What it reads. The schema's `definitions.element` is an `allOf` of `if`/
// `then` arms, one per element type riddler enumerates: the `if` names the
// type as a `const`, and the `then` names that type's fields and which of
// them are required. The definition's own `properties` are the fields every
// element may carry (`key`, `type` and a row child's `weight`). Each arm
// becomes one member of a union discriminated on `type`; a `group` and a
// `row` carry `elements` whose items refer back to the element definition,
// and those become `JourneyElement[]`, so the union is recursive and a
// host's own type or an unknown one may sit inside a container.
//
// What it refuses. Anything it does not know how to type - an arm of another
// shape, a reference to a definition other than the element and the value,
// a combinator inside a field - throws with the place it met it. A re-vendor
// that brings a construct the generator cannot read fails loudly instead of
// writing a type that says less than the schema.

const ELEMENT_REF = "#/definitions/element";
const VALUE_REF = "#/definitions/value";
const WRAP = 88;

// The keywords the element definition itself may carry. Its `not` forbids a
// `condition` on a presented element, which a type leaves out by not naming
// it; any other keyword would be a constraint the generator would drop.
const ELEMENT_KEYWORDS = new Set(["allOf", "description", "not", "properties", "required", "type"]);

function fail(where, message) {
  throw new Error(`element types: ${where}: ${message}`);
}

function literal(value, where) {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  return fail(where, `a const or enum value of kind ${typeof value} is not read`);
}

function arrayOf(item) {
  return /[|&]/.test(item) && !item.startsWith("{") ? `(${item})[]` : `${item}[]`;
}

const READ_KEYWORDS = new Set([
  "$ref",
  "const",
  "enum",
  "type",
  "items",
  "properties",
  "required",
  "additionalProperties",
  "description",
  // Constraints a type cannot state; the server holds the value to them.
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "minItems",
  "uniqueItems",
  "pattern",
]);

function typeOf(schema, where) {
  for (const keyword of Object.keys(schema)) {
    if (!READ_KEYWORDS.has(keyword)) {
      fail(where, `the keyword ${keyword} is not read`);
    }
  }
  if (schema.$ref !== undefined) {
    if (schema.$ref === ELEMENT_REF) return "JourneyElement";
    if (schema.$ref === VALUE_REF) return "unknown";
    return fail(where, `a reference to ${schema.$ref} is not read`);
  }
  if (schema.const !== undefined) return literal(schema.const, where);
  if (schema.enum !== undefined) {
    return schema.enum.map((value) => literal(value, where)).join(" | ");
  }
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (schema.type === undefined) return "unknown";
  return types.map((type) => scalar(type, schema, where)).join(" | ");
}

function scalar(type, schema, where) {
  switch (type) {
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      if (schema.items === undefined) return "unknown[]";
      return arrayOf(typeOf(schema.items, `${where}.items`));
    case "object":
      if (schema.properties !== undefined) {
        return objectType(schema.properties, schema.required ?? [], where, "");
      }
      if (schema.additionalProperties !== undefined) {
        return `Record<string, ${typeOf(schema.additionalProperties, `${where}.additionalProperties`)}>`;
      }
      return "Record<string, unknown>";
    default:
      return fail(where, `the type ${type} is not read`);
  }
}

function doc(description, indent) {
  if (description === undefined) return "";
  if (typeof description !== "string") fail("description", "a description is not a string");
  const words = description.replaceAll("*/", "* /").split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (line !== "" && line.length + 1 + word.length > WRAP) {
      lines.push(line);
      line = word;
    } else {
      line = line === "" ? word : `${line} ${word}`;
    }
  }
  lines.push(line);
  if (lines.length === 1) return `${indent}/** ${lines[0]} */\n`;
  return `${indent}/**\n${lines.map((text) => `${indent} * ${text}`).join("\n")}\n${indent} */\n`;
}

function field(name, schema, required, where, indent) {
  const key = /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
  const optional = required ? "" : "?";
  return `${doc(schema.description, indent)}${indent}${key}${optional}: ${typeOf(schema, where)};\n`;
}

function objectType(properties, required, where, head) {
  const names = Object.keys(properties);
  for (const name of required) {
    if (!names.includes(name)) fail(where, `the required field ${name} has no schema`);
  }
  const body = names
    .map((name) => field(name, properties[name], required.includes(name), `${where}.${name}`, "  "))
    .join("");
  return `{\n${head}${body}}`;
}

/** The type each arm names, or a throw naming the arm it could not read. */
function armType(arm, index) {
  const where = `definitions.element.allOf[${index}]`;
  const keys = Object.keys(arm).sort().join(",");
  if (keys !== "if,then") fail(where, `an arm of the keys ${keys} is not read`);
  const test = arm.if;
  const ifKeys = Object.keys(test).sort().join(",");
  const discriminant = test.properties?.type?.const;
  if (
    ifKeys !== "properties,required" ||
    Object.keys(test.properties).join(",") !== "type" ||
    Object.keys(test.properties.type).join(",") !== "const" ||
    typeof discriminant !== "string" ||
    test.required.join(",") !== "type"
  ) {
    fail(where, "an arm whose if is not one const on type is not read");
  }
  return discriminant;
}

/**
 * The element arms of the schema, in schema order: each type and its `then`.
 * Throws when the element definition has a shape the generator does not read.
 */
export function elementArms(schema) {
  const element = schema?.definitions?.element;
  if (element === undefined) fail("definitions.element", "the schema has no element definition");
  for (const keyword of Object.keys(element)) {
    if (!ELEMENT_KEYWORDS.has(keyword)) {
      fail("definitions.element", `the keyword ${keyword} is not read`);
    }
  }
  if (!Array.isArray(element.allOf)) fail("definitions.element", "it has no allOf of arms");
  const seen = new Set();
  return element.allOf.map((arm, index) => {
    const type = armType(arm, index);
    if (seen.has(type)) fail(`definitions.element.allOf[${index}]`, `${type} has two arms`);
    seen.add(type);
    const then = arm.then;
    for (const keyword of Object.keys(then)) {
      if (!["properties", "required", "not"].includes(keyword)) {
        fail(`definitions.element.allOf[${index}].then`, `the keyword ${keyword} is not read`);
      }
    }
    // A `not` is read only as a list of fields the type may not carry, none of
    // which the type names; leaving them out of the member is how it is typed.
    if (then.not !== undefined) {
      const forbidden = then.not.required;
      const named = { ...element.properties, ...then.properties };
      if (
        Object.keys(then.not).join(",") !== "required" ||
        !Array.isArray(forbidden) ||
        forbidden.some((name) => named[name] !== undefined)
      ) {
        fail(
          `definitions.element.allOf[${index}].then.not`,
          "only a not of fields left unnamed is read",
        );
      }
    }
    return { type, then };
  });
}

/**
 * The TypeScript source of the element types: `HostElements`, `RiddlerElement`
 * (one member per arm) and `JourneyElement`. `source` names where the schema
 * came from, for the file's header. The text is unformatted; the command runs
 * the formatter over it.
 */
export function renderElementTypes(schema, source) {
  const arms = elementArms(schema);
  const element = schema.definitions.element;
  const base = element.properties ?? {};
  const baseRequired = element.required ?? [];
  if (base.type?.type !== "string") {
    fail("definitions.element.properties.type", "the discriminant is not a string");
  }

  const members = arms.map(({ type, then }) => {
    const where = `element ${type}`;
    const required = [...new Set([...baseRequired, ...(then.required ?? [])])];
    const own = then.properties ?? {};
    const properties = { ...base, ...own };
    delete properties.type;
    for (const name of required) {
      if (name !== "type" && properties[name] === undefined) {
        fail(where, `the required field ${name} has no schema`);
      }
    }
    const head = `  type: ${JSON.stringify(type)};\n`;
    const body = Object.keys(properties)
      .map((name) =>
        field(name, properties[name], required.includes(name), `${where}.${name}`, "  "),
      )
      .join("");
    return `{\n${head}${body}}`;
  });

  return [
    "// GENERATED FILE - do not edit by hand.",
    "//",
    "// Written by scripts/generate-element-types.mjs from",
    `// ${source.file},`,
    `// vendored from ${source.repository} at ${source.tag}`,
    `// (${source.commit}).`,
    "// The arms of the schema's element definition are the members of `RiddlerElement`.",
    "// To change it, re-vendor with `node scripts/vendor.mjs refresh riddler <tag>` and run",
    "// `pnpm run elements:generate`; the gate's `elements:check` stage fails when this file",
    "// and the vendored schema disagree.",
    "",
    "/**",
    " * A host's own element types, added by TypeScript module augmentation: a host adds",
    " * each of its types' shapes under any property name, and `JourneyElement` then",
    " * carries it.",
    " */",
    "// biome-ignore lint/suspicious/noEmptyInterface: an interface, because a host's module augmentation merges into it; a type alias cannot be augmented",
    "export interface HostElements {}",
    "",
    doc(element.description, "").trimEnd(),
    `export type RiddlerElement =\n${members.map((member) => `  | ${member}`).join("\n")};`,
    "",
    "/** An element of riddler's types, of a host's own, or of any other type. */",
    "export type JourneyElement =",
    "  | RiddlerElement",
    "  | HostElements[keyof HostElements]",
    "  | { type: string; key?: string; [field: string]: unknown };",
    "",
  ].join("\n");
}
