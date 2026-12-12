// @vitest-environment jsdom

// The React Native binding's question defaults (ADR-0001, Decisions 8, 11
// and 15, and the Notes of 2026-12-11 on the DOM components and on the React
// Native components), rendered in jsdom with `react-native` aliased to
// react-native-web (vitest.config.ts): a `TextInput` is drawn as an `input`
// or a `textarea`, a `Switch` as a checkbox with the role `switch`, and a
// `Pressable` as an element carrying its role.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RiddlerElement } from "../src/core/elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyPayload } from "../src/core/envelope.js";
import { JourneyError, type JourneyTransport } from "../src/core/transport.js";
import type { ElementProps } from "../src/hooks/types.js";
import { defaultComponents, Journey } from "../src/native/index.js";
import { screenWith, settled, transportFor } from "./native-helpers.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function draw(
  answer: JourneyAnswer,
  props: Record<string, unknown> = {},
  payload?: JourneyPayload,
) {
  const fake = transportFor(answer, payload);
  const view = render(
    createElement(Journey, { transport: fake.transport, journey: "journey-1", ...props }),
  );
  await settled();
  return { ...fake, view };
}

const continueButton = {
  type: "button",
  key: "details_next",
  label: "Continue",
  outcome: "details_submitted",
};

async function pressContinue(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByText("Continue"));
  });
  await settled();
}

function finding(elementKey: string | null, message: string, authorMessage: string | null = null) {
  return {
    code: "invalid",
    message,
    field: null,
    elementKey,
    position: null,
    authorMessage,
  } satisfies JourneyFinding;
}

/** The one text field drawn in `root`: a `TextInput` is an input or a textarea. */
function textField(root: Element): HTMLInputElement {
  const fields = root.querySelectorAll("input:not([type='checkbox']), textarea");
  expect(fields).toHaveLength(1);
  return fields[0] as HTMLInputElement;
}

function type(field: Element, value: string): void {
  fireEvent.change(field, { target: { value } });
}

describe("the question defaults", () => {
  it("are exported for all four question types beside the display types", () => {
    expect(Object.keys(defaultComponents).sort()).toEqual([
      "boolean_question",
      "button",
      "choice_question",
      "divider",
      "group",
      "heading",
      "image",
      "link",
      "row",
      "secret_question",
      "text",
      "text_question",
    ]);
  });

  it("draw a screen of questions without the notice, its button enabled", async () => {
    await draw(
      screenWith([
        { key: "first_name", type: "text_question", label: "First name" },
        {
          key: "card_type",
          type: "choice_question",
          label: "Which card?",
          select: "one",
          answer_options: [{ label: "Standard card", value: "standard" }],
        },
        { key: "lending_rules", type: "boolean_question", label: "I agree" },
        { key: "library_pin", type: "secret_question", label: "PIN", held: false },
        continueButton,
      ]),
    );
    expect(screen.queryByText(/cannot be shown here/)).toBeNull();
    expect(screen.getByRole("button").getAttribute("aria-disabled")).toBeNull();
  });
});

describe("a text question", () => {
  const question = (fields: Record<string, unknown>) =>
    screenWith([
      { key: "first_name", type: "text_question", label: "First name", ...fields },
      continueButton,
    ]);

  it("is its label, a text input holding the presented value, and its help, and sends what is typed", async () => {
    const { view, of } = await draw(
      question({ placeholder: "Rosa", help: "As on your proof of address.", value: "Ro" }),
    );
    expect(screen.getByText("First name")).toBeTruthy();
    expect(screen.getByText("As on your proof of address.")).toBeTruthy();
    const field = textField(view.container);
    expect(field.tagName).toBe("INPUT");
    expect(field.value).toBe("Ro");
    expect(field.getAttribute("placeholder")).toBe("Rosa");
    expect(field.getAttribute("aria-label")).toBe("First name");
    type(field, "Rosa");
    expect(field.value).toBe("Rosa");
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ first_name: "Rosa" });
  });

  it("is named by its accessible label where it has one", async () => {
    const { view } = await draw(question({ accessible_label: "Your first name" }));
    expect(textField(view.container).getAttribute("aria-label")).toBe("Your first name");
  });

  it("is a multiline input under the multiline style, and a single line under another format", async () => {
    let { view } = await draw(question({ style: "multiline", value: "First line" }));
    expect(textField(view.container).tagName).toBe("TEXTAREA");
    cleanup();
    ({ view } = await draw(question({ style: "multiline", format: "pattern" })));
    expect(textField(view.container).tagName).toBe("TEXTAREA");
    cleanup();
    ({ view } = await draw(question({ style: "multiline", format: "email" })));
    expect(textField(view.container).tagName).toBe("INPUT");
  });

  it("draws a slider and a stepper as a text input, and sends what is typed as text", async () => {
    const { view, of } = await draw(
      question({ format: "integer", style: "slider", min: 1, max: 20, step: 1, value: 3 }),
    );
    const field = textField(view.container);
    expect(field.value).toBe("3");
    type(field, "12");
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ first_name: "12" });
  });

  it("takes a date and a time as text in riddler's format, sent as typed", async () => {
    const { view, of } = await draw(
      screenWith([
        { key: "birth_date", type: "text_question", label: "Date of birth", format: "date" },
        { key: "opens_at", type: "text_question", label: "Opens at", format: "time" },
        continueButton,
      ]),
    );
    const fields = view.container.querySelectorAll("input");
    type(fields[0] as Element, "1990-04-12");
    type(fields[1] as Element, "09:30:15");
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({
      birth_date: "1990-04-12",
      opens_at: "09:30:15",
    });
  });
});

describe("a datetime question", () => {
  const datetime = (fields: Record<string, unknown> = {}) =>
    screenWith([
      {
        key: "first_session",
        type: "text_question",
        label: "First session",
        format: "datetime",
        ...fields,
      },
      continueButton,
    ]);

  async function typed(wall: string, props: Record<string, unknown> = {}, fields = {}) {
    const drawn = await draw(datetime(fields), props);
    const field = textField(drawn.view.container);
    type(field, wall);
    await pressContinue();
    return { ...drawn, field };
  }

  function inZone<T>(zone: string, run: () => Promise<T>): Promise<T> {
    const before = process.env.TZ;
    process.env.TZ = zone;
    return run().finally(() => {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    });
  }

  // Sabotage: sending the wall time typed without its offset turns this red.
  it("sends the wall time typed with the device zone's offset, and keeps showing the wall time", async () => {
    await inZone("America/Denver", async () => {
      const { of, field } = await typed("2026-12-14T09:30");
      expect(of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-12-14T09:30-07:00",
      });
      expect(field.value).toBe("2026-12-14T09:30");
    });
  });

  it("reads a wall time the device's zone skips or passes twice with the offset in force before the change", async () => {
    await inZone("America/Denver", async () => {
      const skipped = await typed("2026-03-08T02:30");
      expect(skipped.of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-03-08T02:30-07:00",
      });
      cleanup();
      const twice = await typed("2026-11-01T01:30");
      expect(twice.of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-11-01T01:30-06:00",
      });
    });
  });

  it("writes an offset of zero as Z", async () => {
    await inZone("UTC", async () => {
      const { of } = await typed("2026-12-14T09:30:15");
      expect(of("submit")[0]?.request.responses).toEqual({ first_session: "2026-12-14T09:30:15Z" });
    });
  });

  it("sends the host zone's offset where the host passes timeZone and zoneOffset", async () => {
    const zoneOffset = vi.fn((_wall: string, _zone: string) => -300);
    const { of } = await typed("2026-12-14T09:30", { timeZone: "America/New_York", zoneOffset });
    expect(of("submit")[0]?.request.responses).toEqual({
      first_session: "2026-12-14T09:30-05:00",
    });
    expect(zoneOffset).toHaveBeenCalledWith("2026-12-14T09:30", "America/New_York");
  });

  it("uses the device's zone where only one of timeZone and zoneOffset is passed", async () => {
    await inZone("America/Denver", async () => {
      const { of } = await typed("2026-12-14T09:30", { timeZone: "America/New_York" });
      expect(of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-12-14T09:30-07:00",
      });
    });
  });

  it("shows a presented value as the wall time it is in the zone", async () => {
    await inZone("America/Denver", async () => {
      const { view } = await draw(datetime({ value: "2026-12-14T16:30:05Z" }));
      expect(textField(view.container).value).toBe("2026-12-14T09:30:05");
    });
    cleanup();
    const zoneOffset = (wall: string) => (wall.startsWith("2026-07") ? -240 : -300);
    const { view } = await draw(datetime({ value: "2026-07-01T16:30Z" }), {
      timeZone: "America/New_York",
      zoneOffset,
    });
    expect(textField(view.container).value).toBe("2026-07-01T12:30");
  });

  it("shows and sends text that is not yet a wall time as typed, and an empty answer when cleared", async () => {
    const { view, of } = await draw(datetime({ value: "2026-12-14T16:30Z" }));
    const field = textField(view.container);
    type(field, "2026-12-1");
    expect(field.value).toBe("2026-12-1");
    type(field, "");
    expect(field.value).toBe("");
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ first_session: "" });
  });
});

describe("a choice question", () => {
  const options = [
    { label: "Standard card", value: "standard" },
    { label: "Family card", value: "family" },
    { label: "Student card", value: "student", description: "For patrons in full-time education" },
  ];
  const choice = (fields: Record<string, unknown>) =>
    screenWith([
      {
        key: "card_type",
        type: "choice_question",
        label: "Which card?",
        answer_options: options,
        select: "one",
        ...fields,
      },
      continueButton,
    ]);

  // Sabotage: sending an option's label in place of its value turns this red.
  it("is its label and a radio per option, an option's description beside it, and sends the option pressed", async () => {
    const { of } = await draw(choice({ value: "standard" }));
    expect(screen.getByText("Which card?")).toBeTruthy();
    expect(screen.getByRole("radiogroup")).toBeTruthy();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("aria-label"))).toEqual([
      "Standard card",
      "Family card",
      "Student card",
    ]);
    expect(radios[2]?.textContent).toContain("For patrons in full-time education");
    fireEvent.click(radios[2] as Element);
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ card_type: "student" });
  });

  it("sends the presented value where nothing is pressed, and the last option pressed", async () => {
    const { of } = await draw(choice({ value: "family" }));
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ card_type: "family" });
    cleanup();
    const again = await draw(choice({}));
    const radios = screen.getAllByRole("radio");
    fireEvent.click(radios[0] as Element);
    fireEvent.click(radios[1] as Element);
    fireEvent.click(radios[1] as Element);
    await pressContinue();
    expect(again.of("submit")[0]?.request.responses).toEqual({ card_type: "family" });
  });

  it("draws a checkbox per option under many, and sends the options ticked", async () => {
    const { of } = await draw(choice({ select: "many", value: ["family"] }));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    fireEvent.click(boxes[0] as Element);
    fireEvent.click(boxes[1] as Element);
    fireEvent.click(boxes[2] as Element);
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ card_type: ["standard", "student"] });
  });

  it("draws the chips, dropdown, list and searchable hints as the same plain options", async () => {
    for (const fields of [
      { style: "chips" },
      { style: "dropdown" },
      { select: "many", style: "list" },
      { searchable: true },
    ]) {
      await draw(choice(fields));
      const role = fields.select === "many" ? "checkbox" : "radio";
      expect(screen.getAllByRole(role), JSON.stringify(fields)).toHaveLength(3);
      expect(document.querySelectorAll("input, select, textarea")).toHaveLength(0);
      cleanup();
    }
  });
});

describe("a boolean question", () => {
  it("is its label and a switch named by it, and sends true or false", async () => {
    const { of } = await draw(
      screenWith([
        {
          key: "lending_rules",
          type: "boolean_question",
          label: "I agree to the lending rules",
          help: "You can read them at the desk.",
        },
        continueButton,
      ]),
    );
    expect(screen.getByText("I agree to the lending rules")).toBeTruthy();
    expect(screen.getByText("You can read them at the desk.")).toBeTruthy();
    const toggle = screen.getByRole("switch") as HTMLInputElement;
    expect(toggle.getAttribute("aria-label")).toBe("I agree to the lending rules");
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ lending_rules: true });
  });

  it("shows a presented true, and sends false once switched off", async () => {
    const { of } = await draw(
      screenWith([
        { key: "lending_rules", type: "boolean_question", label: "I agree", value: true },
        continueButton,
      ]),
    );
    const toggle = screen.getByRole("switch") as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await pressContinue();
    expect(of("submit")[0]?.request.responses).toEqual({ lending_rules: false });
  });
});

describe("a secret question", () => {
  const pin = {
    key: "library_pin",
    type: "secret_question",
    label: "Choose a PIN",
    held: false,
    required: true,
  };
  const secret = (fields: Record<string, unknown> = {}) =>
    screenWith([{ ...pin, ...fields }, continueButton]);

  it("is a password input with autocorrect, autocapitalize and autocomplete off", async () => {
    const { view } = await draw(secret());
    const field = textField(view.container);
    expect(field.getAttribute("type")).toBe("password");
    expect(field.getAttribute("autocorrect")).toBe("off");
    expect(field.getAttribute("autocapitalize")).toBe("none");
    expect(field.getAttribute("autocomplete")).toBe("off");
    expect(field.getAttribute("aria-label")).toBe("Choose a PIN");
    expect(field.value).toBe("");
  });

  // Sabotage (required): the secret input's value is empty after a submit
  // and after a refused submit. Mutation: keep it - draw a copy of what was
  // typed that the component holds itself rather than the hook's value -
  // and this turns red.
  it("is empty again after a submit the server takes, and after one it refuses", async () => {
    const taken = await draw(secret());
    let field = textField(taken.view.container);
    type(field, "4321");
    expect(field.value).toBe("4321");
    await pressContinue();
    expect(taken.of("submit")[0]?.request.responses).toEqual({ library_pin: "4321" });
    expect(field.value).toBe("");
    cleanup();

    // Refused: the server answers no screen and a finding naming the
    // question, so the same screen stays drawn with the finding beside it.
    const refused = await draw(
      secret(),
      {},
      {
        journey: "journey-1",
        answer: null,
        findings: [finding("library_pin", "is too short", "A PIN has four digits.")],
      },
    );
    field = textField(refused.view.container);
    type(field, "12");
    await pressContinue();
    expect(refused.of("submit")[0]?.request.responses).toEqual({ library_pin: "12" });
    expect(screen.getByText("A PIN has four digits.")).toBeTruthy();
    expect(textField(refused.view.container).value).toBe("");
  });

  it("is empty again after a submit the transport rejects", async () => {
    const answer = secret();
    const transport = {
      read: () => Promise.resolve(answer),
      start: () => Promise.reject(new JourneyError("transport", "unused")),
      submit: () => Promise.reject(new JourneyError("transport", "the network is down")),
      back: () => Promise.reject(new JourneyError("transport", "unused")),
    } as unknown as JourneyTransport;
    const view = render(createElement(Journey, { transport, journey: "journey-1" }));
    await settled();
    const field = textField(view.container);
    type(field, "4321");
    await pressContinue();
    expect(field.value).toBe("");
  });

  it("never draws a value the server presented", async () => {
    const element = { ...pin, value: "from-the-server" };
    const props: ElementProps<Extract<RiddlerElement, { type: "secret_question" }>> = {
      element: element as unknown as Extract<RiddlerElement, { type: "secret_question" }>,
      blocked: false,
      findings: [],
      value: undefined,
      setValue: () => undefined,
      press: () => undefined,
      children: null,
    };
    const drawn = render(createElement(defaultComponents.secret_question, props));
    expect(textField(drawn.container).value).toBe("");
    expect(drawn.container.textContent).not.toContain("from-the-server");
  });

  it("shows the held text where a value is held, the package's or the host's", async () => {
    await draw(secret({ held: true }));
    expect(screen.getByText("A value is held.")).toBeTruthy();
    cleanup();
    await draw(secret({ held: true }), { heldText: "Your PIN is set." });
    expect(screen.getByText("Your PIN is set.")).toBeTruthy();
    expect(screen.queryByText("A value is held.")).toBeNull();
    cleanup();
    await draw(secret());
    expect(screen.queryByText("A value is held.")).toBeNull();
  });
});

describe("a question's findings", () => {
  // Sabotage: drawing a question without its findings turns this red.
  it("are drawn beside it, inside a group, its author's message first, and not as alerts", async () => {
    const elements = [
      {
        type: "group",
        key: "about_you",
        title: "About you",
        elements: [
          { key: "first_name", type: "text_question", label: "First name" },
          { key: "library_pin", type: "secret_question", label: "PIN", held: false },
        ],
      },
      {
        key: "card_type",
        type: "choice_question",
        label: "Which card?",
        select: "one",
        answer_options: [{ label: "Standard card", value: "standard" }],
      },
      { key: "lending_rules", type: "boolean_question", label: "I agree" },
      { ...continueButton },
    ];
    const findings = [
      finding("first_name", "is required", "Tell us your first name."),
      finding("library_pin", "is too short"),
      finding("card_type", "is required", "Pick a card."),
      finding("lending_rules", "must be accepted"),
    ];
    await draw(
      screenWith(elements, { back: true }),
      {},
      { journey: "journey-1", answer: null, findings },
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Back"));
    });
    await settled();
    const beside: [string, string][] = [
      ["Tell us your first name.", "First name"],
      ["is too short", "PIN"],
      ["Pick a card.", "Which card?"],
      ["must be accepted", "I agree"],
    ];
    for (const [text, label] of beside) {
      const node = screen.getByText(text);
      expect(node.getAttribute("role"), text).not.toBe("alert");
      // Beside its own question: in the one View that holds the question's label.
      expect(node.parentElement?.contains(screen.getByText(label)), text).toBe(true);
      for (const [, other] of beside) {
        if (other !== label) {
          expect(node.parentElement?.contains(screen.getByText(other)), `${text} ${other}`).toBe(
            false,
          );
        }
      }
    }
    expect(screen.queryByText("is required")).toBeNull();
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });
});

describe("a question on a blocked screen", () => {
  it("stays enabled while every button is disabled", async () => {
    await draw(
      screenWith([
        { key: "first_name", type: "text_question", label: "First name" },
        { key: "lending_rules", type: "boolean_question", label: "I agree" },
        {
          key: "card_type",
          type: "choice_question",
          label: "Which card?",
          select: "one",
          answer_options: [{ label: "Standard card", value: "standard" }],
        },
        { type: "branch_picker", key: "home_branch" },
        continueButton,
      ]),
    );
    expect(screen.getByText(/cannot be shown here/)).toBeTruthy();
    expect(screen.getByRole("button").getAttribute("aria-disabled")).toBe("true");
    expect(
      (document.querySelector("input:not([type='checkbox'])") as HTMLInputElement).readOnly,
    ).toBe(false);
    expect((screen.getByRole("switch") as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByRole("radio").getAttribute("aria-disabled")).toBeNull();
  });
});
