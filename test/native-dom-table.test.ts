// @vitest-environment jsdom

// One table of the recorded Journey fixtures, drawn through the React DOM
// binding's `Journey` and the React Native binding's alike (`react-native`
// aliased to react-native-web), asserting the same observable facts of
// each: what is drawn, the roles, which controls are disabled, the notice of
// a blocked screen, Back, progress, where findings go, each question's label
// and what each text field shows.
//
// The two bindings draw the same types, the four question types included, so
// no row takes the fallback on one binding and not on the other.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { Linking } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JourneyElement } from "../src/core/elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyPayload } from "../src/core/envelope.js";
import type { JourneyTransport } from "../src/core/transport.js";
import { wallFor } from "../src/hooks/datetime.js";
import * as native from "../src/native/index.js";
import * as dom from "../src/react/index.js";
import { answerOf, fixturesDir, type Screen, settled, transportFor } from "./native-helpers.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const notice = "Part of this screen cannot be shown here, so it cannot be sent.";
const questionTypes = new Set([
  "text_question",
  "choice_question",
  "boolean_question",
  "secret_question",
]);

interface Binding {
  readonly name: string;
  readonly Journey: (props: { transport: JourneyTransport; journey: string }) => ReactElement;
  readonly draws: ReadonlySet<string>;
  /** The images drawn in `root`. */
  images(root: HTMLElement): number;
  /** Where each drawn link leads: its `href` on the DOM, the URL a press hands `Linking` on React Native. */
  leads(links: readonly Element[]): string[];
}

const bindings: readonly Binding[] = [
  {
    name: "React DOM",
    Journey: dom.Journey as unknown as Binding["Journey"],
    draws: new Set(Object.keys(dom.defaultComponents)),
    images: (root) => root.querySelectorAll("img").length,
    leads: (links) => links.map((node) => node.getAttribute("href") ?? ""),
  },
  {
    name: "React Native",
    Journey: native.Journey as unknown as Binding["Journey"],
    draws: new Set(Object.keys(native.defaultComponents)),
    images: (root) => root.querySelectorAll('[role="img"]').length,
    leads: (links) => {
      const opened = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
      for (const node of links) fireEvent.click(node);
      const urls = opened.mock.calls.map((call) => String(call[0]));
      opened.mockRestore();
      return urls;
    },
  },
];

/**
 * The links each recorded fixture is expected to draw, written out by hand so
 * that the URL rule under test is not its own oracle. Every fixture holding a
 * link element is listed, with an empty list where none is drawn, and no
 * other.
 */
const expectedLinks: Readonly<Record<string, readonly { label: string; href: string }[]>> = {
  "registration-card-choice.json": [
    {
      label: "Read the lending rules",
      href: "https://library.example.com/lending-rules",
    },
  ],
  "registration-card-choice-draft.json": [
    {
      label: "Read the lending rules",
      href: "https://library.example.com/lending-rules",
    },
  ],
};

interface Listed {
  file: string;
}

const listed = (
  JSON.parse(readFileSync(join(fixturesDir, "fixtures.json"), "utf8")) as { fixtures: Listed[] }
).fixtures.map((entry) => entry.file);

/** Every element of `elements`, at any depth of a group or a row. */
function walk(elements: readonly JourneyElement[]): JourneyElement[] {
  const all: JourneyElement[] = [];
  for (const element of elements) {
    all.push(element);
    const inner = (element as { elements?: unknown }).elements;
    if (Array.isArray(inner)) all.push(...walk(inner as JourneyElement[]));
  }
  return all;
}

function field(element: JourneyElement, name: string): unknown {
  return (element as unknown as Record<string, unknown>)[name];
}

function disabled(node: Element): boolean {
  return node.hasAttribute("disabled") || node.getAttribute("aria-disabled") === "true";
}

/** What a binding is expected to draw for `answer`. */
function expected(file: string, answer: JourneyAnswer, binding: Binding) {
  if (answer.__typename !== "JourneyScreen") {
    const shown =
      answer.__typename === "JourneyWaiting" && answer.reason === "unsupported_elements";
    return { text: shown ? notice : "" };
  }
  const all = walk(answer.elements);
  const blocked = all.some((element) => !binding.draws.has(element.type));
  const outcomes = answer.moves.outcomes;
  const buttons = all
    .filter((element) => element.type === "button")
    .filter((element) => outcomes.includes(field(element, "outcome") as string))
    .map((element) => ({ name: field(element, "label") as string, disabled: blocked }));
  if (answer.moves.back) buttons.push({ name: "Back", disabled: false });
  return {
    blocked,
    headings: all
      .filter((element) => element.type === "heading")
      .map((element) => field(element, "text") as string),
    texts: all
      .filter((element) => element.type === "text")
      .map((element) => field(element, "text") as string),
    links: expectedLinks[file] ?? [],
    images: all.filter(
      (element) =>
        element.type === "image" &&
        typeof field(element, "src") === "string" &&
        /^(https:\/\/|data:)/.test(field(element, "src") as string),
    ).length,
    questions: all
      .filter((element) => questionTypes.has(element.type))
      .map((element) => field(element, "label") as string),
    buttons,
    progress: answer.progress !== null,
    fields: shownIn(all, binding.name === "React DOM"),
  };
}

/** A text question the DOM binding draws as a range input: a numeric slider with both bounds. */
function drawnAsRange(element: JourneyElement): boolean {
  const format = field(element, "format");
  return (
    field(element, "style") === "slider" &&
    (format === "integer" || format === "number") &&
    typeof field(element, "min") === "number" &&
    typeof field(element, "max") === "number"
  );
}

/**
 * What each text field on a screen is expected to show, sorted: a text
 * question's presented value as text, a datetime's as the wall time it is in
 * the device's zone, and a secret question's nothing.
 */
function shownIn(all: readonly JourneyElement[], ranges: boolean): string[] {
  const shown: string[] = [];
  for (const element of all) {
    if (element.type === "secret_question") shown.push("");
    if (element.type !== "text_question") continue;
    if (ranges && drawnAsRange(element)) continue;
    const value = field(element, "value");
    const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
    shown.push(field(element, "format") === "datetime" ? (wallFor(value, null) ?? "") : text);
  }
  return shown.sort();
}

/**
 * What each text field drawn in `root` shows, sorted: an input other than a
 * checkbox, a radio or a range, or a textarea. A slider is a range input on
 * the DOM, which shows the middle of its bounds where nothing is presented,
 * and a text field on React Native; it is left out of the DOM's fields and
 * its question's facts are the rest of the row's.
 */
function fieldValues(root: HTMLElement): string[] {
  const fields = root.querySelectorAll(
    "input:not([type='checkbox']):not([type='radio']):not([type='range']), textarea",
  );
  return Array.from(fields, (node) => (node as HTMLInputElement).value).sort();
}

async function draw(binding: Binding, answer: JourneyAnswer, payload?: JourneyPayload) {
  const fake = transportFor(answer, payload);
  const view = render(
    createElement(binding.Journey, { transport: fake.transport, journey: "journey-1" }),
  );
  await settled();
  return { ...fake, root: view.container };
}

const rows = listed
  .map((file) => ({ file, answer: answerOf(file) }))
  .filter((row): row is { file: string; answer: JourneyAnswer } => row.answer !== null);

describe("the shared table", () => {
  it("holds every recorded fixture that answers, and only the errors are left out", () => {
    const left = listed.filter((file) => answerOf(file) === null);
    for (const file of left) {
      const text = readFileSync(join(fixturesDir, file), "utf8");
      const parsed = JSON.parse(text) as {
        data?: Record<string, { answer?: unknown } | null>;
        errors?: unknown[];
      };
      const root = parsed.data === undefined ? null : Object.values(parsed.data)[0];
      // An error answer, or a refused move whose findings are drawn on the
      // screen before it (the findings rows below).
      expect(
        (Array.isArray(parsed.errors) && parsed.errors.length > 0) ||
          (root !== null && root !== undefined && root.answer === null),
        file,
      ).toBe(true);
    }
    expect(rows.length).toBeGreaterThan(0);
  });

  it("lists the expected links of every fixture holding a link element, and of no other", () => {
    const holding = rows
      .filter(
        ({ answer }) =>
          answer.__typename === "JourneyScreen" &&
          walk(answer.elements).some((element) => element.type === "link"),
      )
      .map(({ file }) => file)
      .sort();
    expect(Object.keys(expectedLinks).sort()).toEqual(holding);
  });

  it("draws the same types on both bindings", () => {
    const [domBinding, nativeBinding] = bindings;
    expect([...(nativeBinding?.draws ?? [])].sort()).toEqual([...(domBinding?.draws ?? [])].sort());
    for (const type of questionTypes) expect(nativeBinding?.draws.has(type), type).toBe(true);
  });

  for (const { file, answer } of rows) {
    describe(file, () => {
      for (const binding of bindings) {
        it(`is drawn by ${binding.name} as the table expects`, async () => {
          const { root } = await draw(binding, answer);
          const want = expected(file, answer, binding);
          if (answer.__typename !== "JourneyScreen") {
            expect(root.textContent).toBe(want.text);
            return;
          }
          const text = root.textContent ?? "";
          const headings = Array.from(
            root.querySelectorAll('[role="heading"], h1, h2, h3, h4, h5, h6'),
          );
          for (const heading of want.headings ?? []) {
            expect(headings.map((node) => node.textContent)).toContain(heading);
          }
          for (const words of want.texts ?? []) expect(text).toContain(words);
          const links = Array.from(root.querySelectorAll('a, [role="link"]'));
          expect(links.map((node) => node.textContent)).toEqual(
            (want.links ?? []).map((link) => link.label),
          );
          expect(binding.leads(links)).toEqual((want.links ?? []).map((link) => link.href));
          expect(binding.images(root)).toBe(want.images);
          for (const question of want.questions ?? []) expect(text).toContain(question);
          expect(fieldValues(root)).toEqual(want.fields);
          const buttons = Array.from(root.querySelectorAll('button, [role="button"]'));
          expect(
            buttons.map((node) => ({ name: node.textContent, disabled: disabled(node) })),
          ).toEqual(want.buttons);
          expect(text.includes(notice)).toBe(want.blocked);
          expect(root.querySelectorAll('progress, [role="progressbar"]').length).toBe(
            want.progress ? 1 : 0,
          );
        });
      }
    });
  }
});

function finding(elementKey: string | null, message: string): JourneyFinding {
  return { code: "invalid", message, field: null, elementKey, position: null, authorMessage: null };
}

/** The finding texts drawn as alerts, and those drawn without a role. */
function placed(root: HTMLElement, messages: readonly string[]) {
  const nodes = Array.from(root.querySelectorAll("*")).filter(
    (node) => node.children.length === 0 && messages.includes(node.textContent ?? ""),
  );
  return {
    alerts: nodes.filter((node) => node.getAttribute("role") === "alert").map((n) => n.textContent),
    beside: nodes.filter((node) => node.getAttribute("role") !== "alert").map((n) => n.textContent),
  };
}

describe("findings in the shared table", () => {
  it("are placed alike: beside a drawn element, with the screen for one undrawn or named by none", async () => {
    // Back is offered so that the findings arrive by a move both bindings
    // make, a blocked screen included: the payload of a back carries them.
    const start = answerOf("registration-start.json") as Screen;
    const answer: Screen = { ...start, moves: { ...start.moves, back: true } };
    const refused = JSON.parse(
      readFileSync(join(fixturesDir, "registration-details-refused.json"), "utf8"),
    ) as { data: Record<string, JourneyPayload> };
    const recorded = Object.values(refused.data)[0] as JourneyPayload;
    const heading = walk(answer.elements).find((element) => element.type === "heading");
    const findings = [
      ...recorded.findings,
      finding(heading?.key ?? null, "Check this heading."),
      finding(null, "The screen fails a check."),
    ];
    const messages = findings.map((one) => one.authorMessage ?? one.message);
    for (const binding of bindings) {
      const drawn = await draw(binding, answer, { journey: "journey-1", answer: null, findings });
      const button = Array.from(drawn.root.querySelectorAll('button, [role="button"]')).find(
        (node) => node.textContent === "Back",
      );
      await act(async () => {
        if (button !== undefined) fireEvent.click(button);
      });
      await settled();
      const where = placed(drawn.root, messages);
      const recordedTexts = recorded.findings.map((one) => one.authorMessage ?? one.message);
      expect(where.beside).toContain("Check this heading.");
      expect(where.alerts).toContain("The screen fails a check.");
      // The recorded findings name a question both bindings draw.
      for (const text of recordedTexts) expect(where.beside).toContain(text);
      expect(recordedTexts.length).toBeGreaterThan(0);
      cleanup();
    }
  });
});
