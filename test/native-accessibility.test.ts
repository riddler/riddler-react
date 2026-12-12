// @vitest-environment jsdom

// The accessibility props the React Native binding's defaults hand React
// Native's primitives (ADR-0001, Decisions 6 to 8). react-native-web, which
// draws them here, maps `accessibilityRole` and `accessibilityLabel` into the
// page but not `accessibilityState`, `accessibilityHint` or
// `accessibilityValue`, so each primitive is wrapped to record the props it
// is handed, and the props are read as a device would be handed them.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

/** The props of the last primitive drawn with `role`. */
function lastWithRole(role: string): Record<string, unknown> | undefined {
  return drawn.filter((entry) => entry.props.accessibilityRole === role).at(-1)?.props;
}

async function draw(answer: ReturnType<typeof screenWith>) {
  const fake = transportFor(answer);
  render(createElement(Journey, { transport: fake.transport, journey: "journey-1" }));
  await settled();
  return fake;
}

const continueButton = {
  type: "button",
  key: "details_next",
  label: "Continue",
  outcome: "details_submitted",
  accessible_label: "Continue to your card",
  accessible_description: "Sends your details",
};

describe("the React Native defaults' accessibility props", () => {
  // Sabotage: a default given the wrong accessibilityRole turns this red.
  it("give each element the role it calls for", async () => {
    await draw(
      screenWith(
        [
          { type: "heading", key: "h", text: "Your details", level: 1 },
          { type: "image", key: "i", src: "https://library.example/card.png", alt: "A card" },
          { type: "link", key: "l", label: "Rules", href: "https://library.example/rules" },
          { type: "group", key: "g", title: "Name on your card", elements: [] },
          continueButton,
        ],
        { back: true, progress: { step: 2, of: 5 } },
      ),
    );
    const roles = drawn
      .map((entry) => entry.props.accessibilityRole)
      .filter((role) => role !== undefined);
    expect(new Set(roles)).toEqual(new Set(["header", "image", "link", "button", "progressbar"]));
    expect(lastWithRole("image")?.accessibilityLabel).toBe("A card");
    expect(lastWithRole("progressbar")?.accessibilityValue).toEqual({ min: 0, max: 5, now: 2 });
    expect(lastWithRole("progressbar")?.accessibilityLabel).toBe("Progress");
  });

  it("map accessible_label and accessible_description onto accessibilityLabel and accessibilityHint", async () => {
    await draw(
      screenWith([
        { type: "text", key: "t", text: "Bring a photo id.", accessible_description: "A reminder" },
        continueButton,
      ]),
    );
    const button = drawn.find((entry) => entry.props.accessibilityRole === "button")?.props;
    expect(button?.accessibilityLabel).toBe("Continue to your card");
    expect(button?.accessibilityHint).toBe("Sends your details");
    const text = drawn.find((entry) => entry.props.accessibilityHint === "A reminder");
    expect(text?.primitive).toBe("Text");
  });

  it("mark a button disabled in accessibilityState on a blocked screen, and Back not", async () => {
    await draw(screenWith([{ type: "branch_map", key: "map" }, continueButton], { back: true }));
    const buttons = drawn.filter((entry) => entry.props.accessibilityRole === "button");
    const submit = buttons
      .filter((entry) => entry.props.accessibilityLabel === "Continue to your card")
      .at(-1);
    const back = buttons.filter((entry) => entry.props.accessibilityLabel === undefined).at(-1);
    expect(submit?.props.accessibilityState).toEqual({ disabled: true });
    expect(submit?.props.disabled).toBe(true);
    expect(back?.props.accessibilityState).toEqual({ disabled: false });
  });

  it("mark a button enabled in accessibilityState on a screen that is not blocked", async () => {
    const fake = await draw(screenWith([continueButton]));
    expect(lastWithRole("button")?.accessibilityState).toEqual({ disabled: false });
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });
    await settled();
    expect(fake.of("submit")).toHaveLength(1);
  });
});

/** The props of the last `primitive` drawn. */
function lastOf(primitive: string): Record<string, unknown> | undefined {
  return drawn.filter((entry) => entry.primitive === primitive).at(-1)?.props;
}

describe("the React Native question defaults' accessibility props", () => {
  const options = [
    { label: "Standard card", value: "standard" },
    { label: "Student card", value: "student", description: "For patrons in full-time education" },
  ];

  // Sabotage: a format mapped onto the wrong keyboard turns this red.
  it("give a text question the keyboard its format asks for", async () => {
    const cases: [string | undefined, Record<string, unknown>][] = [
      ["email", { keyboardType: "email-address", inputMode: "email" }],
      ["phone", { keyboardType: "phone-pad", inputMode: "tel" }],
      ["integer", { keyboardType: "numeric", inputMode: undefined }],
      ["number", { keyboardType: "numeric", inputMode: undefined }],
      ["pattern", { keyboardType: undefined, inputMode: undefined }],
      ["date", { keyboardType: undefined, inputMode: undefined }],
      ["time", { keyboardType: undefined, inputMode: undefined }],
      ["datetime", { keyboardType: undefined, inputMode: undefined }],
      [undefined, { keyboardType: undefined, inputMode: undefined }],
    ];
    for (const [format, keyboard] of cases) {
      await draw(
        screenWith([{ type: "text_question", key: "q", label: "Answer", format, style: "slider" }]),
      );
      const input = lastOf("TextInput");
      expect(
        { keyboardType: input?.keyboardType, inputMode: input?.inputMode },
        String(format),
      ).toEqual(keyboard);
      expect(input?.multiline, String(format)).toBeUndefined();
      cleanup();
      drawn.length = 0;
    }
  });

  it("give the numeric formats the keyboard of numbers and punctuation on iOS", async () => {
    const { Platform } = await import("react-native");
    const before = Platform.OS;
    (Platform as { OS: string }).OS = "ios";
    try {
      for (const format of ["integer", "number"]) {
        await draw(screenWith([{ type: "text_question", key: "q", label: "Answer", format }]));
        expect(lastOf("TextInput")?.keyboardType, format).toBe("numbers-and-punctuation");
        expect(lastOf("TextInput")?.inputMode, format).toBeUndefined();
        cleanup();
      }
    } finally {
      (Platform as { OS: string }).OS = before;
    }
  });

  it("give a question's View a row element's weight as flex", async () => {
    await draw(
      screenWith([
        {
          type: "row",
          key: "r",
          elements: [{ type: "boolean_question", key: "rules", label: "I agree", weight: 2 }],
        },
      ]),
    );
    const views = drawn.filter((entry) => entry.primitive === "View");
    expect(views.some((entry) => (entry.props.style as { flex?: unknown })?.flex === 2)).toBe(true);
  });

  it("name a text question's input by its accessible label, else its label, with its description as the hint", async () => {
    await draw(
      screenWith([
        {
          type: "text_question",
          key: "q",
          label: "First name",
          accessible_label: "Your first name",
          accessible_description: "As on your card",
          style: "multiline",
        },
      ]),
    );
    expect(lastOf("TextInput")).toMatchObject({
      accessibilityLabel: "Your first name",
      accessibilityHint: "As on your card",
      multiline: true,
    });
  });

  it("give a secret question's input secureTextEntry, with autocorrect and autocapitalize off", async () => {
    await draw(
      screenWith([{ type: "secret_question", key: "pin", label: "Choose a PIN", held: false }]),
    );
    expect(lastOf("TextInput")).toMatchObject({
      secureTextEntry: true,
      autoCorrect: false,
      autoCapitalize: "none",
      autoComplete: "off",
      accessibilityLabel: "Choose a PIN",
      value: "",
    });
    cleanup();
    await draw(
      screenWith([
        {
          type: "secret_question",
          key: "pin",
          label: "Choose a PIN",
          held: false,
          accessible_label: "Library PIN",
        },
      ]),
    );
    expect(lastOf("TextInput")?.accessibilityLabel).toBe("Library PIN");
  });

  // Sabotage: a radio's accessibilityState left without checked turns this red.
  it("give a single choice a radio group of radios, the chosen one checked", async () => {
    await draw(
      screenWith([
        {
          type: "choice_question",
          key: "card",
          label: "Which card?",
          select: "one",
          answer_options: options,
          value: "student",
          accessible_label: "Card",
        },
      ]),
    );
    expect(lastWithRole("radiogroup")?.accessibilityLabel).toBe("Card");
    const radios = drawn.filter((entry) => entry.props.accessibilityRole === "radio");
    expect(radios.at(-2)?.props).toMatchObject({
      accessibilityLabel: "Standard card",
      accessibilityState: { checked: false },
    });
    expect(radios.at(-1)?.props).toMatchObject({
      accessibilityLabel: "Student card",
      accessibilityHint: "For patrons in full-time education",
      accessibilityState: { checked: true },
    });
  });

  it("give a multiple choice a checkbox per option, the ticked ones checked, and no radio group", async () => {
    await draw(
      screenWith([
        {
          type: "choice_question",
          key: "card",
          label: "Which cards?",
          select: "many",
          answer_options: options,
          value: ["standard"],
        },
      ]),
    );
    expect(lastWithRole("radiogroup")).toBeUndefined();
    expect(drawn.some((entry) => entry.props.accessibilityLabel === "Which cards?")).toBe(true);
    const boxes = drawn.filter((entry) => entry.props.accessibilityRole === "checkbox");
    expect(boxes.at(-2)?.props.accessibilityState).toEqual({ checked: true });
    expect(boxes.at(-1)?.props.accessibilityState).toEqual({ checked: false });
    fireEvent.click(screen.getByText("Student card"));
    const after = drawn.filter((entry) => entry.props.accessibilityRole === "checkbox");
    expect(after.at(-1)?.props.accessibilityState).toEqual({ checked: true });
  });

  it("give a boolean question's Switch an accessibilityLabel", async () => {
    await draw(
      screenWith([
        {
          type: "boolean_question",
          key: "rules",
          label: "I agree to the lending rules",
          accessible_description: "The rules are at the desk",
        },
      ]),
    );
    expect(lastOf("Switch")).toMatchObject({
      accessibilityLabel: "I agree to the lending rules",
      accessibilityHint: "The rules are at the desk",
      value: false,
    });
    cleanup();
    await draw(
      screenWith([
        { type: "boolean_question", key: "rules", label: "I agree", accessible_label: "Rules" },
      ]),
    );
    expect(lastOf("Switch")?.accessibilityLabel).toBe("Rules");
  });
});
