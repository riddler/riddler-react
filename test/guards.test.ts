// The hand-written guards and the walk for what the client cannot draw,
// held to the recorded fixtures and to answers shaped to make a careless
// reader throw. The machine's use of them is in journey.test.ts.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { JourneyElement } from "../src/core/elements.generated.js";
import { areElements, isAnswer, isPayload, undrawnElements } from "../src/core/guards.js";

const fixturesDir = fileURLToPath(new URL("fixtures/journeys/", import.meta.url));

interface Entry {
  file: string;
  operation: "journey" | "startJourney" | "submitJourney" | "goBack";
}

const index: { fixtures: Entry[] } = JSON.parse(
  readFileSync(`${fixturesDir}fixtures.json`, "utf8"),
);

function rootValue(entry: Entry): unknown {
  const response = JSON.parse(readFileSync(`${fixturesDir}${entry.file}`, "utf8"));
  return response.data?.[entry.operation] ?? null;
}

const screen = (elements: unknown) => ({
  __typename: "JourneyScreen",
  screen: { key: "patron_name", title: null },
  elements,
  moves: { outcomes: ["next"], back: true },
  progress: null,
  hash: null,
});

/** Shapes a careless reader throws on, each placed at every depth of a group and a row. */
const malformed: ReadonlyArray<[string, unknown]> = [
  ["null", null],
  ["a string", "heading"],
  ["a list", []],
  ["an element with no type", { key: "given_name", label: "Given name" }],
  ["an element whose type is a number", { type: 7, key: "given_name" }],
  ["an element whose type is null", { type: null, key: "given_name" }],
  ["a group whose elements is not a list", { type: "group", key: "card", elements: "x" }],
  ["a row with no elements", { type: "row", key: "name_row" }],
];

/** `element` placed at the top, inside a group, and inside a row inside a group. */
function atEveryDepth(element: unknown): Array<[string, unknown[]]> {
  return [
    ["at the top", [element]],
    ["inside a group", [{ type: "group", key: "card", elements: [element] }]],
    [
      "inside a row inside a group",
      [
        {
          type: "group",
          key: "card",
          elements: [{ type: "row", key: "name_row", elements: [element] }],
        },
      ],
    ],
  ];
}

describe("the guards on the recorded fixtures", () => {
  const answered = index.fixtures.filter((entry) => rootValue(entry) !== null);

  it("read an answer from every fixture that is not an error", () => {
    const errors = index.fixtures.filter((entry) => {
      const response = JSON.parse(readFileSync(`${fixturesDir}${entry.file}`, "utf8"));
      return Array.isArray(response.errors) && response.errors.length > 0;
    });
    expect(answered.length).toBeGreaterThan(0);
    expect(answered.length).toBe(index.fixtures.length - errors.length);
  });

  for (const entry of answered) {
    it(`pass ${entry.file}`, () => {
      const value = rootValue(entry);
      expect(entry.operation === "journey" ? isAnswer(value) : isPayload(value)).toBe(true);
    });
  }
});

describe("the envelope guard", () => {
  it("passes the three answers with the fields each requires", () => {
    expect(isAnswer(screen([]))).toBe(true);
    expect(isAnswer({ ...screen([]), progress: { step: 1, of: 3 } })).toBe(true);
    const { progress: _progress, hash: _hash, ...bare } = screen([]);
    expect(isAnswer(bare)).toBe(true);
    expect(isAnswer({ __typename: "JourneyWaiting" })).toBe(true);
    expect(isAnswer({ __typename: "JourneyWaiting", reason: null, retryAfterMs: null })).toBe(true);
    expect(isAnswer({ __typename: "JourneyDone", result: null })).toBe(true);
  });

  it("refuses an answer that is not one of the three, or lacks what it requires", () => {
    const bad: unknown[] = [
      null,
      undefined,
      "JourneyScreen",
      42,
      [],
      {},
      { __typename: "JourneyElsewhere" },
      { ...screen([]), screen: null },
      { ...screen([]), screen: { key: 7, title: null } },
      { ...screen([]), screen: { key: "patron_name", title: 7 } },
      { ...screen([]), elements: null },
      { ...screen([]), elements: { type: "heading" } },
      { ...screen([]), moves: null },
      { ...screen([]), moves: { outcomes: ["next"], back: "yes" } },
      { ...screen([]), moves: { outcomes: "next", back: true } },
      { ...screen([]), moves: { outcomes: [7], back: true } },
      { ...screen([]), progress: { step: "1", of: 3 } },
      { ...screen([]), progress: 3 },
      { ...screen([]), progress: { step: 1, of: "3" } },
      { ...screen([]), hash: 7 },
      { __typename: "JourneyWaiting", reason: 7, retryAfterMs: null },
      { __typename: "JourneyWaiting", reason: null, retryAfterMs: "5000" },
    ];
    for (const value of bad) expect(isAnswer(value)).toBe(false);
  });

  it("passes a payload with a journey, findings and an answer or none", () => {
    expect(isPayload({ journey: "journey-1", answer: screen([]), findings: [] })).toBe(true);
    const required = {
      code: "required",
      message: "is required",
      field: null,
      elementKey: "given_name",
      position: null,
      authorMessage: null,
    };
    expect(isPayload({ journey: "journey-1", answer: null, findings: [required] })).toBe(true);
  });

  it("refuses a payload with no journey, no findings list, a malformed finding or answer", () => {
    const bad: unknown[] = [
      null,
      "payload",
      { answer: null, findings: [] },
      { journey: 7, answer: null, findings: [] },
      { journey: "journey-1", answer: null },
      { journey: "journey-1", findings: [] },
      { journey: "journey-1", answer: null, findings: "none" },
      { journey: "journey-1", answer: null, findings: [null] },
      { journey: "journey-1", answer: null, findings: [{ message: "is required" }] },
      { journey: "journey-1", answer: null, findings: [{ code: "required" }] },
      { journey: "journey-1", answer: null, findings: [{ code: "required", message: 7 }] },
      {
        journey: "journey-1",
        answer: null,
        findings: [{ code: "required", message: "is required", elementKey: 7 }],
      },
      { journey: "journey-1", answer: { __typename: "JourneyElsewhere" }, findings: [] },
      { journey: "journey-1", answer: screen([null]), findings: [] },
    ];
    for (const value of bad) expect(isPayload(value)).toBe(false);
  });
});

describe("the element guard", () => {
  for (const [shape, element] of malformed) {
    for (const [depth, elements] of atEveryDepth(element)) {
      it(`refuses ${shape} ${depth}, and does not throw`, () => {
        expect(() => areElements(elements)).not.toThrow();
        expect(areElements(elements)).toBe(false);
        expect(isAnswer(screen(elements))).toBe(false);
      });
    }
  }

  it("passes an element of a type it does not know, and does not enter it", () => {
    const branchMap = { type: "branch_map", key: "branch_map", elements: "not read" };
    for (const [, elements] of atEveryDepth(branchMap)) {
      expect(areElements(elements)).toBe(true);
    }
  });
});

describe("the walk for what the client cannot draw", () => {
  const draws = new Set(["heading", "text_question", "button", "group", "row"]);

  it("marks nothing on a screen of types it draws", () => {
    const elements = [
      { type: "heading", key: "title", level: 1, text: "Your name" },
      {
        type: "group",
        key: "card",
        elements: [{ type: "row", key: "name_row", elements: [{ type: "text_question" }] }],
      },
    ] as unknown as JourneyElement[];
    expect(undrawnElements(elements, draws).size).toBe(0);
  });

  it("marks each element it cannot draw, at every depth, by the object itself", () => {
    const top = { type: "branch_map", key: "branch_map" };
    const inGroup = { type: "card_preview" };
    const inRow = { type: "branch_map", key: "second_map" };
    const elements = [
      top,
      {
        type: "group",
        key: "card",
        elements: [
          inGroup,
          { type: "row", key: "name_row", elements: [{ type: "text_question" }, inRow] },
        ],
      },
    ] as unknown as JourneyElement[];
    const undrawn = undrawnElements(elements, draws);
    expect([...undrawn]).toEqual([top, inGroup, inRow]);
  });

  it("marks a container it does not draw, and nothing inside it", () => {
    const row = {
      type: "row",
      key: "name_row",
      elements: [{ type: "text_question" }, { type: "branch_map" }],
    };
    const noRow = new Set(["text_question", "group"]);
    const undrawn = undrawnElements(
      [{ type: "group", key: "card", elements: [row] }] as never,
      noRow,
    );
    expect([...undrawn]).toEqual([row]);
  });
});
