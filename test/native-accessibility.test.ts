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
    Text: wrap("Text"),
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
