// The Journey fixtures under test/fixtures/journeys/ are whole GraphQL
// responses, recorded from the reference embedder by
// `scripts/record-fixtures.mjs` or written by hand where it cannot answer,
// and indexed in `fixtures.json`. This suite holds each one to what the
// vendored files say an answer is:
//
//   - the whole response against riddler_graphql's schema definition: the
//     recorded data is executed back through the document the built-in
//     transport sends, with the schema's own types serializing every value,
//     and has to come out unchanged - so a field the document does not
//     select, a value of the wrong type, a null where the schema says non-null
//     or a `__typename` outside the answer union all turn it red;
//   - every element, at any depth of a group or a row, against riddler's
//     presented-answer JSON Schema;
//   - the checks the recording script ran before writing it: no header, no
//     cookie, no credential, no secret question carrying a value.
//
// `graphql` and the JSON Schema validator are development dependencies, used
// here and nowhere under src/.

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import { buildSchema, type ExecutionResult, execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { fixtureProblems, sessionValue } from "../scripts/lib/journey-fixtures.mjs";
import {
  goBackDocument,
  journeyDocument,
  startJourneyDocument,
  submitJourneyDocument,
} from "../src/core/graphql-documents.js";

const root = new URL("../", import.meta.url);
const fixturesDir = fileURLToPath(new URL("test/fixtures/journeys/", root));

const schema = buildSchema(
  readFileSync(
    fileURLToPath(new URL("vendor/riddler_graphql/riddler_graphql.graphql", root)),
    "utf8",
  ),
);
const answerSchema = JSON.parse(
  readFileSync(fileURLToPath(new URL("vendor/riddler/presented-answer.schema.json", root)), "utf8"),
);

// Draft-07, as the vendored schema declares, which is the validator's default.
const ajv = new Ajv({ allErrors: true });
ajv.addSchema(answerSchema, "presented-answer");
const validElements = ajv.compile({
  type: "array",
  items: { $ref: "presented-answer#/definitions/element" },
});

const operations = {
  journey: { document: journeyDocument, variables: { id: "j" } },
  startJourney: {
    document: startJourneyDocument,
    variables: { path: "p", scope: { kind: "k", id: "i" } },
  },
  submitJourney: {
    document: submitJourneyDocument,
    variables: { journey: "j", screen: "s", outcome: "o", responses: {} },
  },
  goBack: { document: goBackDocument, variables: { journey: "j", screen: "s" } },
} as const;

type Operation = keyof typeof operations;

interface Entry {
  file: string;
  source: "recorded" | "hand-written";
  commit: string | null;
  operation: Operation;
  supports: string[] | null;
  shows: string;
}

interface Index {
  recordedFrom: { repository: string; commit: string };
  fixtures: Entry[];
}

interface GraphQLError {
  message: string;
  path?: string[];
  extensions?: { code?: string };
}

interface Response {
  data: Record<string, unknown> | null;
  errors?: GraphQLError[];
}

// What the recording script holds and never writes: the embedder's session
// cookie by its name and by the prefix of its signed value, and the value it
// types into the secret question. The script refuses an answer carrying any
// of them; the suite refuses a committed fixture that does.
const sessionCookie = "_statifier_examples_key";
const signedSession = "SFMyNTY.";
const typedPin = "8642";

const index: Index = JSON.parse(readFileSync(`${fixturesDir}fixtures.json`, "utf8"));

function load(file: string): Response {
  return JSON.parse(readFileSync(`${fixturesDir}${file}`, "utf8"));
}

/** The response's data executed back through the operation's document. */
function reexecuted(operation: Operation, data: Record<string, unknown> | null): ExecutionResult {
  const { document, variables } = operations[operation];
  return execute({
    schema,
    document: parse(document),
    rootValue: data ?? {},
    variableValues: variables,
  }) as ExecutionResult;
}

/** Why a response is not one the schema definition answers, or nothing. */
function responseProblems(operation: Operation, response: Response): string[] {
  const problems: string[] = [];
  const keys = Object.keys(response).filter((key) => key !== "data" && key !== "errors");
  if (keys.length > 0) problems.push(`the response carries ${keys.join(", ")}`);
  if (response.data === null || typeof response.data !== "object") {
    return [...problems, "the response carries no data object"];
  }
  if (Object.keys(response.data).join() !== operation) {
    problems.push(`the data is not the ${operation} field alone`);
  }
  const result = reexecuted(operation, response.data);
  for (const error of result.errors ?? []) problems.push(`the schema refuses it: ${error.message}`);
  if (JSON.stringify(sorted(result.data)) !== JSON.stringify(sorted(response.data))) {
    problems.push("the data does not come back unchanged through the schema definition");
  }
  for (const error of response.errors ?? []) {
    if (typeof error.message !== "string") problems.push("an error carries no message");
    if (error.path?.[0] !== operation) problems.push("an error names another field");
    if (response.data[operation] !== null) problems.push("an error beside a non-null answer");
  }
  return problems;
}

/** A value with every object's keys in order, so key order is not compared. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, sorted(item)]),
    );
  }
  return value;
}

/** The answer under the operation's field: the read's own, or a payload's. */
function answerOf(operation: Operation, response: Response): Record<string, unknown> | null {
  const field = response.data?.[operation] as Record<string, unknown> | null | undefined;
  if (!field) return null;
  return (operation === "journey" ? field : field.answer) as Record<string, unknown> | null;
}

/** Every element list a screen answer carries, as the vendored schema's errors. */
function elementProblems(operation: Operation, response: Response): string[] {
  const answer = answerOf(operation, response);
  if (answer?.__typename !== "JourneyScreen") return [];
  if (validElements(answer.elements)) return [];
  return (validElements.errors ?? []).map((error) => `${error.instancePath} ${error.message}`);
}

function elementsOf(answer: Record<string, unknown> | null): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const element of list as Record<string, unknown>[]) {
      found.push(element);
      walk(element.elements);
    }
  };
  walk(answer?.elements);
  return found;
}

const recorded = index.fixtures.filter((entry) => entry.source === "recorded");
const handWritten = index.fixtures.filter((entry) => entry.source === "hand-written");

describe("the fixtures index", () => {
  it("names every fixture file once, and no file it does not hold", () => {
    const files = readdirSync(fixturesDir)
      .filter((file) => file !== "fixtures.json")
      .sort();
    const named = index.fixtures.map((entry) => entry.file);
    expect(new Set(named).size).toBe(named.length);
    expect([...named].sort()).toEqual(files);
  });

  it("says of each fixture which it is, and the commit a recorded one came from", () => {
    expect(index.recordedFrom.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const entry of index.fixtures) {
      expect(["recorded", "hand-written"]).toContain(entry.source);
      expect(Object.keys(operations)).toContain(entry.operation);
      expect(entry.shows).not.toBe("");
      expect(entry.commit).toBe(entry.source === "recorded" ? index.recordedFrom.commit : null);
    }
    expect(recorded.length).toBeGreaterThan(0);
    expect(handWritten.length).toBeGreaterThan(0);
  });
});

describe("every fixture", () => {
  for (const entry of index.fixtures) {
    describe(entry.file, () => {
      const response = load(entry.file);

      it("is a response the vendored schema definition answers", () => {
        expect(responseProblems(entry.operation, response)).toEqual([]);
      });

      it("carries elements the vendored JSON Schema admits", () => {
        expect(elementProblems(entry.operation, response)).toEqual([]);
      });

      it("holds no header, no credential and no secret question's value", () => {
        expect(fixtureProblems(response, [sessionCookie, signedSession])).toEqual([]);
        expect(JSON.stringify(response)).not.toContain(`"${typedPin}"`);
      });
    });
  }
});

describe("what the fixtures show", () => {
  const answers = index.fixtures.map((entry) => ({
    entry,
    response: load(entry.file),
    answer: answerOf(entry.operation, load(entry.file)),
  }));
  const codes = (entry: Entry) => (load(entry.file).errors ?? []).map((e) => e.extensions?.code);

  it("records the one refusal, an invalid scope, findings, a back and a draft", () => {
    const codesRecorded = recorded.flatMap(codes);
    expect(codesRecorded).toContain("NO_SUCH_JOURNEY");
    expect(codesRecorded).toContain("INVALID_JOURNEY_SCOPE");
    expect(
      answers.some(
        ({ entry, response }) =>
          entry.source === "recorded" &&
          ((response.data?.submitJourney as { findings?: unknown[] } | null)?.findings?.length ??
            0) > 0,
      ),
    ).toBe(true);
    expect(recorded.map((entry) => entry.operation)).toContain("goBack");
  });

  it("records the address group and its row as a tree with riddler.screens/2, flattened with no set", () => {
    const tree = answerOf("journey", load("registration-details-screens-2.json"));
    const flat = answerOf("journey", load("registration-details-no-set.json"));
    const types = (answer: Record<string, unknown> | null) => elementsOf(answer).map((e) => e.type);
    expect(types(tree)).toEqual(expect.arrayContaining(["group", "row"]));
    expect(types(flat)).not.toContain("group");
    expect(types(flat)).not.toContain("row");
  });

  it("records the library's own kind drawn with its set and waiting without it", () => {
    const withSet = answerOf("journey", load("home-branch-with-set.json"));
    const withoutSet = answerOf("journey", load("home-branch-without-set.json"));
    expect(elementsOf(withSet).map((e) => e.type)).toContain("branch_picker");
    expect(withoutSet).toMatchObject({
      __typename: "JourneyWaiting",
      reason: "unsupported_elements",
    });
  });

  it("writes by hand DRAFT_NOT_SUPPORTED, an unknown type and a null retry hint", () => {
    expect(handWritten.flatMap(codes)).toContain("DRAFT_NOT_SUPPORTED");
    const enumerated = answerSchema.definitions.element.allOf.map(
      (arm: { if: { properties: { type: { const: string } } } }) => arm.if.properties.type.const,
    );
    const handAnswers = answers.filter(({ entry }) => entry.source === "hand-written");
    expect(
      handAnswers.some(({ answer }) =>
        elementsOf(answer).some((e) => !enumerated.includes(e.type)),
      ),
    ).toBe(true);
    expect(
      handAnswers.some(
        ({ answer }) => answer?.__typename === "JourneyWaiting" && answer.retryAfterMs === null,
      ),
    ).toBe(true);
  });
});

describe("the checks", () => {
  const screen = load("registration-details-screens-2.json");

  /** A copy of the screen read, and the answer inside it to change. */
  function copy(): { response: Response; answer: Record<string, unknown> } {
    const response = structuredClone(screen);
    const answer = answerOf("journey", response);
    if (!answer) throw new Error("the screen read carries no answer");
    return { response, answer };
  }

  it("turn red on a response the schema definition does not answer", () => {
    const broken = copy();
    (broken.answer.moves as { back: unknown }).back = "false";
    expect(responseProblems("journey", broken.response)).not.toEqual([]);
    const extra = copy();
    extra.answer.unselected = 1;
    expect(responseProblems("journey", extra.response)).not.toEqual([]);
  });

  it("turn red on an element the JSON Schema refuses", () => {
    const broken = copy();
    const question = elementsOf(broken.answer).find((e) => e.type === "text_question");
    if (!question) throw new Error("the screen carries no text question");
    question.label = 7;
    expect(elementProblems("journey", broken.response)).not.toEqual([]);
  });

  it("turn red on a secret question's value, a header key or a value the recording used", () => {
    const secret = copy();
    const pin = elementsOf(secret.answer).find((e) => e.type === "secret_question");
    if (!pin) throw new Error("the screen carries no secret question");
    pin.value = "0000";
    expect(fixtureProblems(secret.response, [])).toEqual([
      expect.stringContaining("is a secret question carrying a value"),
    ]);
    expect(fixtureProblems({ data: { Cookie: "x" } }, [])).toEqual([
      "$.data.Cookie names a header or a credential",
    ]);
    expect(fixtureProblems({ data: { journey: "a-visitor-id" } }, ["visitor-id", ""])).toEqual([
      "$.data.journey holds a value the recording used",
    ]);
  });

  it("read a session id out of a signed session cookie", () => {
    // `%{"visitor" => "V-1", "librarian_of" => "riverside"}` in Erlang's
    // external term format, base64url, between a protected header and a
    // signature, the shape a Plug session cookie takes.
    const term = Buffer.from([
      131,
      116,
      0,
      0,
      0,
      2,
      109,
      0,
      0,
      0,
      7,
      ...Buffer.from("visitor"),
      109,
      0,
      0,
      0,
      3,
      ...Buffer.from("V-1"),
      119,
      12,
      ...Buffer.from("librarian_of"),
      109,
      0,
      0,
      0,
      9,
      ...Buffer.from("riverside"),
    ]);
    const cookie = `SFMyNTY.${term.toString("base64url")}.signature`;
    expect(sessionValue(cookie, "visitor")).toBe("V-1");
    expect(sessionValue(cookie, "librarian_of")).toBe("riverside");
    expect(sessionValue(cookie, "missing")).toBeUndefined();
    expect(sessionValue("no-payload", "visitor")).toBeUndefined();
  });
});
