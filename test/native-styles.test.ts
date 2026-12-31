// @vitest-environment jsdom

// The styles the React Native binding's defaults hand React Native's
// primitives (ADR-0001, Decision 6 and the Note of 2026-12-31 on what the
// image and divider draw). jsdom lays nothing out, so each primitive is
// wrapped to record the props it is handed, and the style is read from them.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JourneyFinding, JourneyPayload } from "../src/core/envelope.js";
import { Journey } from "../src/native/index.js";
import { screenWith, settled, transportFor } from "./native-helpers.js";

interface Drawn {
  primitive: string;
  props: Record<string, unknown>;
}

const drawn: Drawn[] = [];

vi.mock("react-native", async (importOriginal) => {
  const original = (await importOriginal()) as Record<string, unknown>;
  const { createElement: make } = await import("react");
  const wrap = (primitive: string) => {
    const Inner = original[primitive] as Parameters<typeof make>[0];
    return (props: Record<string, unknown>) => {
      drawn.push({ primitive, props });
      return make(Inner, props);
    };
  };
  return {
    ...original,
    Image: wrap("Image"),
    Pressable: wrap("Pressable"),
    Switch: wrap("Switch"),
    Text: wrap("Text"),
    TextInput: wrap("TextInput"),
    View: wrap("View"),
  };
});

afterEach(() => {
  cleanup();
  drawn.length = 0;
});

async function draw(
  elements: unknown[],
  props: Record<string, unknown> = {},
  payload?: JourneyPayload,
) {
  const answer = screenWith(elements, { back: true });
  const fake = transportFor(answer, payload);
  render(createElement(Journey, { transport: fake.transport, journey: "journey-1", ...props }));
  await settled();
}

/** Draws `elements`, then again with `message` found against `elementKey`. */
async function drawWithFinding(elements: unknown[], elementKey: string, message: string) {
  const finding: JourneyFinding = {
    code: "invalid",
    message,
    field: null,
    elementKey,
    position: null,
    authorMessage: null,
  };
  await draw(elements, {}, { journey: "journey-1", answer: null, findings: [finding] });
  drawn.length = 0;
  await act(async () => {
    fireEvent.click(screen.getByText("Back"));
  });
  await settled();
  expect(screen.getByText(message)).toBeTruthy();
}

/** The one style a primitive's `style` prop comes to. */
function flat(props: Record<string, unknown> | undefined): unknown {
  return StyleSheet.flatten(props?.style as Parameters<typeof StyleSheet.flatten>[0]);
}

/** The props of the last primitive drawn with `label` as its accessibility label. */
function labelled(label: string): Record<string, unknown> | undefined {
  return drawn.filter((entry) => entry.props.accessibilityLabel === label).at(-1)?.props;
}

const card = {
  type: "image",
  key: "card",
  src: "https://library.example/card.png",
  alt: "A library card",
};
const rule = { type: "divider", key: "rule", accessible_label: "Section break" };
const medium = { width: "100%", height: 200 };
const hairline = {
  width: "100%",
  height: StyleSheet.hairlineWidth,
  backgroundColor: "#808080",
};

describe("the React Native image default", () => {
  // Sabotage: dropping a height, or drawing every size as one, turns this red.
  it.each([
    ["icon", { width: 24, height: 24 }],
    ["avatar", { width: 48, height: 48 }],
    ["small", { width: "100%", height: 120 }],
    ["medium", medium],
    ["large", { width: "100%", height: 320 }],
    ["banner", { width: "100%", aspectRatio: 3 }],
  ])("draws the size %s", async (size, style) => {
    await draw([{ ...card, size }]);
    expect(flat(labelled("A library card"))).toEqual(style);
  });

  // Sabotage: looking a size up without `Object.hasOwn` turns the inherited names red.
  it.each([
    [undefined],
    [null],
    [""],
    ["poster"],
    ["Icon"],
    ["constructor"],
    ["toString"],
    ["__proto__"],
    [24],
  ])("draws the size %s as medium", async (size) => {
    await draw([size === undefined ? card : { ...card, size }]);
    expect(flat(labelled("A library card"))).toEqual(medium);
  });

  // Sabotage: ignoring `fit`, or handing an unknown one on, turns this red.
  it.each([
    ["contain", "contain"],
    ["cover", "cover"],
    [undefined, "contain"],
    [null, "contain"],
    ["", "contain"],
    ["fill", "contain"],
    ["constructor", "contain"],
  ])("draws the fit %s with the resize mode %s", async (fit, resizeMode) => {
    await draw([fit === undefined ? card : { ...card, fit }]);
    expect(labelled("A library card")?.resizeMode).toBe(resizeMode);
  });
});

describe("the React Native divider default", () => {
  // Sabotage: dropping the height or the grey turns this red.
  it("draws a full-width hairline in mid grey", async () => {
    await draw([rule]);
    expect(StyleSheet.hairlineWidth).toBeGreaterThan(0);
    expect(flat(labelled("Section break"))).toEqual(hairline);
  });
});

describe("a sized image and a divider in a row", () => {
  const row = {
    type: "row",
    key: "card_row",
    elements: [
      { ...card, size: "icon", weight: 1 },
      { ...rule, weight: 2 },
    ],
  };

  // Sabotage: replacing the default's style with the weight, or the weight with it, turns this red.
  it("take their weight as flex over their own style", async () => {
    await draw([row]);
    expect(flat(labelled("A library card"))).toEqual({ width: 24, height: 24, flex: 1 });
    expect(flat(labelled("Section break"))).toEqual({ ...hairline, flex: 2 });
  });

  it.each([
    ["card", "A library card", "This card cannot be shown.", { width: 24, height: 24 }, 1],
    ["rule", "Section break", "This rule is out of place.", hairline, 2],
  ])(
    "leave the weight to the View holding %s and its finding",
    async (key, label, message, style, weight) => {
      await drawWithFinding([row], key, message);
      expect(flat(labelled(label))).toEqual(style);
      const holders = drawn.filter(
        (entry) => entry.primitive === "View" && entry.props.accessibilityLabel === undefined,
      );
      expect(holders.map((entry) => flat(entry.props))).toContainEqual({ flex: weight });
    },
  );
});

describe("what a host replaces, and what stays unstyled", () => {
  it("draws a host's image and divider with none of the default's style", async () => {
    const HostImage = (): ReactNode => createElement("p", null, "Host image");
    const HostDivider = (): ReactNode => createElement("p", null, "Host divider");
    await draw([card, rule], { components: { image: HostImage, divider: HostDivider } });
    expect(screen.getByText("Host image")).toBeTruthy();
    expect(screen.getByText("Host divider")).toBeTruthy();
    expect(drawn.filter((entry) => entry.primitive === "Image")).toEqual([]);
    expect(drawn.filter((entry) => entry.props.style !== undefined)).toEqual([]);
  });

  // Sabotage: giving any other default a style turns this red.
  it("styles no other default", async () => {
    await draw([
      { type: "heading", key: "h", text: "Your details", level: 1 },
      { type: "text", key: "t", text: "Bring a photo id." },
      { type: "link", key: "l", label: "Rules", href: "https://library.example/rules" },
      { type: "text_question", key: "given_name", label: "Given name", help: "As on your id" },
      {
        type: "choice_question",
        key: "home_branch",
        label: "Home branch",
        answer_options: [{ value: "north", label: "North" }],
      },
      { type: "boolean_question", key: "news", label: "Send me news" },
      { type: "secret_question", key: "pin", label: "PIN" },
      { type: "group", key: "g", title: "Your card", elements: [] },
      { type: "button", key: "next", label: "Continue", outcome: "details_submitted" },
    ]);
    expect(new Set(drawn.map((entry) => entry.primitive))).toEqual(
      new Set(["Pressable", "Switch", "Text", "TextInput", "View"]),
    );
    expect(drawn.filter((entry) => entry.props.style !== undefined)).toEqual([]);
  });
});
