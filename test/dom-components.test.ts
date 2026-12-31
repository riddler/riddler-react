// @vitest-environment jsdom

// The React DOM binding's default components and its `Journey` component
// (ADR-0001, Decisions 5 to 8 and 11, and the Note of 2026-12-11 on the DOM
// components), rendered with the React testing library on jsdom over the
// Journey fixtures under test/fixtures/journeys/, read unchanged, and over
// screens written here in the same two domains for what the recorded
// endpoint does not present.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JourneyElement, RiddlerElement } from "../src/core/elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyPayload } from "../src/core/envelope.js";
import type { JourneyTransport } from "../src/core/transport.js";
import type { ElementProps } from "../src/hooks/types.js";
import { defaultComponents, Journey } from "../src/react/index.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
});

const fixturesDir = join(process.cwd(), "test", "fixtures", "journeys");

/** The `data` of a fixture's recorded response: its one root field. */
function fixture<T>(file: string): T {
  const text = readFileSync(join(fixturesDir, file), "utf8");
  const data = (JSON.parse(text) as { data: Record<string, T> }).data;
  return Object.values(data)[0] as T;
}

/** The screen a fixture answers, whether it is a read's answer or a move's payload. */
function screenOf(file: string): Extract<JourneyAnswer, { __typename: "JourneyScreen" }> | null {
  const text = readFileSync(join(fixturesDir, file), "utf8");
  const parsed = JSON.parse(text) as { data?: Record<string, unknown> };
  if (parsed.data === undefined) return null;
  const root = Object.values(parsed.data)[0] as Record<string, unknown> | null;
  if (root === null) return null;
  const answer = (root.__typename === undefined ? root.answer : root) as JourneyAnswer | null;
  return answer !== null && answer.__typename === "JourneyScreen" ? answer : null;
}

interface Recorded {
  operation: string;
  request: Record<string, unknown>;
}

/** A transport that answers `read` with `answer` and records every call. */
function transportFor(answer: JourneyAnswer, payload?: JourneyPayload) {
  const calls: Recorded[] = [];
  const settle = (operation: string, value: unknown) => (request: Record<string, unknown>) => {
    calls.push({ operation, request });
    return Promise.resolve(value);
  };
  const moved: JourneyPayload = payload ?? { journey: "journey-1", answer, findings: [] };
  const transport = {
    start: settle("start", moved),
    read: settle("read", answer),
    submit: settle("submit", moved),
    back: settle("back", moved),
  } as unknown as JourneyTransport;
  return { transport, calls, of: (op: string) => calls.filter((call) => call.operation === op) };
}

async function settled(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

/** `Journey` drawn over `answer`, read as the Journey `journey-1`, with `props`. */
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

type Screen = Extract<JourneyAnswer, { __typename: "JourneyScreen" }>;

/** A screen of `elements` under `key`, with `outcomes` and `back`. */
function screenWith(
  elements: unknown[],
  options: {
    key?: string;
    title?: string | null;
    outcomes?: string[];
    back?: boolean;
    progress?: { step: number; of: number } | null;
  } = {},
): Screen {
  return {
    __typename: "JourneyScreen",
    screen: { key: options.key ?? "patron_details", title: options.title ?? null },
    elements: elements as JourneyElement[],
    moves: { outcomes: options.outcomes ?? ["details_submitted"], back: options.back ?? false },
    progress: options.progress ?? null,
    hash: null,
  };
}

function byKey(container: HTMLElementLike, key: string): HTMLElementLike | null {
  return container.querySelector(`[data-riddler-key="${key}"]`);
}

/** As much of a DOM element as these tests read. */
interface HTMLElementLike {
  querySelector(selector: string): HTMLElementLike | null;
  querySelectorAll(selector: string): ArrayLike<HTMLElementLike>;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  readonly tagName: string;
  readonly textContent: string | null;
  readonly children: ArrayLike<HTMLElementLike>;
  readonly parentElement: HTMLElementLike | null;
  readonly id: string;
  value: string;
  checked: boolean;
  disabled: boolean;
}

function only(container: HTMLElementLike, selector: string): HTMLElementLike {
  const found = container.querySelector(selector);
  if (found === null) throw new Error(`nothing matches ${selector}`);
  return found;
}

const continueButton = {
  key: "details_continue",
  label: "Continue",
  outcome: "details_submitted",
  type: "button",
};

describe("every recorded screen", () => {
  const files = readdirSync(fixturesDir)
    .filter((file) => file.endsWith(".json") && file !== "fixtures.json")
    .filter((file) => screenOf(file) !== null)
    .sort();

  it("is more than a handful", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  // Each element of a type the package draws, at any depth, is drawn with
  // its key where it is one the screen shows: a button its moves list, an
  // image whose src is drawn.
  it.each(files)("%s renders through the defaults", async (file) => {
    const answer = screenOf(file) as Screen;
    const { view } = await draw(answer, { baseUrl: "https://library.example" });
    const root = view.container as unknown as HTMLElementLike;
    const section = only(root, "section.riddler-screen");
    expect(section.getAttribute("data-riddler-screen")).toBe(answer.screen.key);
    const walk = (elements: readonly JourneyElement[]): void => {
      for (const element of elements) {
        const { type, key, outcome, elements: inner } = element as Record<string, unknown>;
        if (typeof type !== "string" || !(type in defaultComponents)) continue;
        if (type === "button" && !answer.moves.outcomes.includes(outcome as string)) continue;
        const node = byKey(section, key as string);
        expect(node, `${file}: ${String(key)}`).not.toBeNull();
        expect(node?.getAttribute("data-riddler-element")).toBe(type);
        if (Array.isArray(inner)) walk(inner as JourneyElement[]);
      }
    };
    walk(answer.elements);
  });
});

describe("the twelve defaults", () => {
  it("are exported for every type riddler presents, and nothing else", () => {
    expect(Object.keys(defaultComponents).sort()).toEqual(
      [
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
      ].sort(),
    );
    expect(Object.isFrozen(defaultComponents)).toBe(true);
  });

  it("a host wraps a default it reads back out, with no cast", async () => {
    type TextElement = Extract<RiddlerElement, { type: "text" }>;
    const Wrapped = (props: ElementProps<TextElement>): ReactNode =>
      createElement("div", { "data-wrapped": "" }, createElement(defaultComponents.text, props));
    const answer = screenWith([
      { key: "details_intro", type: "text", text: "A card is free." },
      continueButton,
    ]);
    const { view } = await draw(answer, { components: { text: Wrapped } });
    const root = view.container as unknown as HTMLElementLike;
    const wrapped = only(root, "[data-wrapped]");
    expect(byKey(wrapped, "details_intro")?.textContent).toBe("A card is free.");
  });
});

describe("a heading, a text, a divider", () => {
  it("draw the heading at its level, the text as a paragraph with its style class, the divider as a rule", async () => {
    const { view } = await draw(
      screenWith([
        { key: "details_heading", type: "heading", level: 2, text: "Register" },
        { key: "bad_heading", type: "heading", level: 9, text: "Not drawn" },
        { key: "details_intro", type: "text", text: "A card is free.", style: "caption" },
        { key: "details_more", type: "text", text: "More." },
        { key: "details_divider", type: "divider", accessible_label: "Section break" },
      ]),
    );
    const root = view.container as unknown as HTMLElementLike;
    expect(byKey(root, "details_heading")?.tagName).toBe("H2");
    expect(byKey(root, "details_heading")?.getAttribute("class")).toBe("riddler-heading");
    expect(byKey(root, "bad_heading")).toBeNull();
    expect(byKey(root, "details_intro")?.tagName).toBe("P");
    expect(byKey(root, "details_intro")?.getAttribute("class")).toBe(
      "riddler-text riddler-text-caption",
    );
    expect(byKey(root, "details_more")?.getAttribute("class")).toBe(
      "riddler-text riddler-text-body",
    );
    expect(byKey(root, "details_divider")?.tagName).toBe("HR");
    expect(byKey(root, "details_divider")?.getAttribute("aria-label")).toBe("Section break");
  });
});

describe("an accessible label and description", () => {
  it("are an aria-label and a hidden text the node names in aria-describedby", async () => {
    const { view } = await draw(
      screenWith([
        {
          key: "details_heading",
          type: "heading",
          level: 1,
          text: "Register",
          accessible_label: "Register for a card",
          accessible_description: "Takes two minutes.",
        },
        { key: "plain_heading", type: "heading", level: 1, text: "Plain", accessible_label: "  " },
      ]),
    );
    const root = view.container as unknown as HTMLElementLike;
    const heading = byKey(root, "details_heading") as HTMLElementLike;
    expect(heading.getAttribute("aria-label")).toBe("Register for a card");
    const describedBy = heading.getAttribute("aria-describedby") as string;
    const description = root.querySelector(`[id="${describedBy}"]`) as HTMLElementLike;
    expect(description.hasAttribute("hidden")).toBe(true);
    expect(description.hasAttribute("data-riddler-accessible-description")).toBe(true);
    expect(description.textContent).toBe("Takes two minutes.");
    const plain = byKey(root, "plain_heading") as HTMLElementLike;
    expect(plain.hasAttribute("aria-label")).toBe(false);
    expect(plain.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("an image", () => {
  const image = (src: string) =>
    screenWith([
      {
        key: "library_logo",
        type: "image",
        src,
        alt: "Riverbend Public Library",
        size: "small",
        fit: "contain",
      },
    ]);

  it("draws an https src, a data URL, and a host-relative src resolved against baseUrl's origin", async () => {
    const drawnSrc = async (src: string, baseUrl?: string) => {
      const { view } = await draw(image(src), baseUrl === undefined ? {} : { baseUrl });
      const node = byKey(view.container as unknown as HTMLElementLike, "library_logo");
      const value = node?.getAttribute("src") ?? null;
      cleanup();
      return value;
    };
    expect(await drawnSrc("https://library.example/logo.svg")).toBe(
      "https://library.example/logo.svg",
    );
    expect(await drawnSrc("data:image/png;base64,iVBORw0KGgo=")).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(await drawnSrc("/images/logo.svg", "https://library.example/app/")).toBe(
      "https://library.example/images/logo.svg",
    );
  });

  // Sabotage: drawing a src the rule refuses turns this red.
  it("draws nothing for any other src, and a host-relative one with no baseUrl", async () => {
    for (const src of [
      "/images/logo.svg",
      "http://library.example/logo.svg",
      "//evil.example/logo.svg",
      "javascript:alert(1)",
      "images/logo.svg",
      "/\t/evil.example/logo.svg",
      "/\\evil.example/logo.svg",
      "",
    ]) {
      const { view } = await draw(image(src));
      expect(byKey(view.container as unknown as HTMLElementLike, "library_logo"), src).toBeNull();
      cleanup();
    }
  });

  it("carries its alt, size and fit", async () => {
    const { view } = await draw(image("https://library.example/logo.svg"));
    const node = byKey(
      view.container as unknown as HTMLElementLike,
      "library_logo",
    ) as HTMLElementLike;
    expect(node.tagName).toBe("IMG");
    expect(node.getAttribute("alt")).toBe("Riverbend Public Library");
    expect(node.getAttribute("data-riddler-size")).toBe("small");
    expect(node.getAttribute("data-riddler-fit")).toBe("contain");
    expect(node.getAttribute("class")).toBe("riddler-image");
  });
});

describe("a link", () => {
  const link = (href: string) =>
    screenWith([
      { key: "rules_link", type: "link", href, label: "Read the lending rules", style: "quiet" },
    ]);

  it("draws an https href and a host-relative one resolved against baseUrl", async () => {
    let { view } = await draw(link("https://library.example/rules"));
    let node = byKey(view.container as unknown as HTMLElementLike, "rules_link") as HTMLElementLike;
    expect(node.tagName).toBe("A");
    expect(node.getAttribute("href")).toBe("https://library.example/rules");
    expect(node.textContent).toBe("Read the lending rules");
    expect(node.getAttribute("data-riddler-style")).toBe("quiet");
    cleanup();
    ({ view } = await draw(link("/rules"), { baseUrl: "https://library.example" }));
    node = byKey(view.container as unknown as HTMLElementLike, "rules_link") as HTMLElementLike;
    expect(node.getAttribute("href")).toBe("https://library.example/rules");
  });

  // Sabotage: drawing a javascript: href turns this red.
  it("draws nothing for javascript:, http:, a protocol-relative href, a data URL or a host-relative one with no baseUrl", async () => {
    for (const href of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "http://library.example/rules",
      "//evil.example/rules",
      "data:text/html,hello",
      "/rules",
      " https://library.example/rules",
    ]) {
      const { view } = await draw(link(href));
      expect(byKey(view.container as unknown as HTMLElementLike, "rules_link"), href).toBeNull();
      cleanup();
    }
    const { view } = await draw(link("/rules"), { baseUrl: "not a url" });
    expect(byKey(view.container as unknown as HTMLElementLike, "rules_link")).toBeNull();
  });
});

describe("a text question", () => {
  const question = (fields: Record<string, unknown>) =>
    screenWith([
      { key: "first_name", type: "text_question", label: "First name", ...fields },
      continueButton,
    ]);

  async function input(fields: Record<string, unknown>, props: Record<string, unknown> = {}) {
    const drawn = await draw(question(fields), props);
    const root = drawn.view.container as unknown as HTMLElementLike;
    const wrapper = byKey(root, "first_name") as HTMLElementLike;
    return { ...drawn, wrapper, control: only(wrapper, "[data-riddler-input]") };
  }

  it("is a labelled input carrying its placeholder, required, help and style, and sends what is typed", async () => {
    const { wrapper, control, of } = await input({
      placeholder: "Rosa",
      required: true,
      help: "As on your proof of address.",
      style: "unusual",
      value: "Ro",
    });
    expect(wrapper.getAttribute("class")).toBe("riddler-text-question");
    expect(wrapper.getAttribute("data-riddler-style")).toBe("unusual");
    const label = only(wrapper, "label");
    expect(label.getAttribute("for")).toBe(control.id);
    expect(control.getAttribute("type")).toBe("text");
    expect(control.getAttribute("placeholder")).toBe("Rosa");
    expect(control.hasAttribute("required")).toBe(true);
    expect(control.value).toBe("Ro");
    const help = only(wrapper, "[data-riddler-help]");
    expect(control.getAttribute("aria-describedby")).toBe(help.id);
    fireEvent.change(control as never, { target: { value: "Rosa" } });
    fireEvent.click(screen.getByText("Continue"));
    await settled();
    expect(of("submit")[0]?.request.responses).toEqual({ first_name: "Rosa" });
  });

  it("takes its input type from the format, and a style where the format admits it", async () => {
    const cases: [Record<string, unknown>, string, string | null][] = [
      [{ format: "email" }, "email", null],
      [{ format: "phone" }, "tel", null],
      [{ format: "date", min: "1900-01-01", max: "2026-12-31" }, "date", null],
      [{ format: "time", min: "09:00" }, "time", null],
      [{ format: "integer", style: "slider", min: 1, max: 20, step: 1 }, "range", "1"],
      [{ format: "number", style: "stepper", min: 0.5 }, "number", "any"],
      [{ format: "integer", style: "stepper", min: 0.5 }, "text", null],
      [{ format: "integer", style: "slider", min: 1 }, "text", null],
      [{ format: "email", style: "multiline" }, "email", null],
    ];
    for (const [fields, type, step] of cases) {
      const { control } = await input(fields);
      expect(control.getAttribute("type"), JSON.stringify(fields)).toBe(type);
      expect(control.getAttribute("step"), JSON.stringify(fields)).toBe(step);
      cleanup();
    }
    const { control } = await input({ format: "date", min: "1900-01-01", max: "2026-12-31" });
    expect(control.getAttribute("min")).toBe("1900-01-01");
    expect(control.getAttribute("max")).toBe("2026-12-31");
  });

  it("is a textarea under the multiline style", async () => {
    const { control } = await input({ style: "multiline", value: "First line" });
    expect(control.tagName).toBe("TEXTAREA");
    expect(control.value).toBe("First line");
  });

  it("a time input moves by the second where a value or a bound carries seconds", async () => {
    let { control } = await input({ format: "time", min: "09:00:30" });
    expect(control.getAttribute("step")).toBe("1");
    cleanup();
    ({ control } = await input({ format: "time", value: "10:15" }));
    expect(control.hasAttribute("step")).toBe(false);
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

  async function picked(wall: string, props: Record<string, unknown> = {}, fields = {}) {
    const drawn = await draw(datetime(fields), props);
    const root = drawn.view.container as unknown as HTMLElementLike;
    const control = only(byKey(root, "first_session") as HTMLElementLike, "input");
    expect(control.getAttribute("type")).toBe("datetime-local");
    fireEvent.change(control as never, { target: { value: wall } });
    fireEvent.click(screen.getByText("Continue"));
    await settled();
    return { ...drawn, control };
  }

  function inZone<T>(zone: string, run: () => Promise<T>): Promise<T> {
    const before = process.env.TZ;
    process.env.TZ = zone;
    return run().finally(() => {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    });
  }

  it("sends the wall time picked with the device zone's offset", async () => {
    await inZone("America/Denver", async () => {
      const { of } = await picked("2026-12-14T09:30");
      expect(of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-12-14T09:30-07:00",
      });
    });
  });

  it("reads a wall time the device's zone skips or passes twice with the offset in force before the change", async () => {
    await inZone("America/Denver", async () => {
      const skipped = await picked("2026-03-08T02:30");
      expect(skipped.of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-03-08T02:30-07:00",
      });
      cleanup();
      const twice = await picked("2026-11-01T01:30");
      expect(twice.of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-11-01T01:30-06:00",
      });
    });
  });

  it("writes an offset of zero as Z", async () => {
    await inZone("UTC", async () => {
      const { of } = await picked("2026-12-14T09:30:15");
      expect(of("submit")[0]?.request.responses).toEqual({ first_session: "2026-12-14T09:30:15Z" });
    });
  });

  it("sends the host zone's offset where the host passes timeZone and zoneOffset", async () => {
    const zoneOffset = vi.fn((_wall: string, _zone: string) => -300);
    const { of } = await picked("2026-12-14T09:30", { timeZone: "America/New_York", zoneOffset });
    expect(of("submit")[0]?.request.responses).toEqual({
      first_session: "2026-12-14T09:30-05:00",
    });
    expect(zoneOffset).toHaveBeenCalledWith("2026-12-14T09:30", "America/New_York");
  });

  it("uses the device's zone where only one of timeZone and zoneOffset is passed", async () => {
    await inZone("America/Denver", async () => {
      const { of } = await picked("2026-12-14T09:30", { timeZone: "America/New_York" });
      expect(of("submit")[0]?.request.responses).toEqual({
        first_session: "2026-12-14T09:30-07:00",
      });
    });
  });

  it("shows a presented value, min and max as the wall times they are in the zone", async () => {
    await inZone("America/Denver", async () => {
      const { view } = await draw(
        datetime({
          value: "2026-12-14T16:30:05Z",
          min: "2026-12-01T00:00Z",
          max: "2026-12-31T23:59+00:00",
        }),
      );
      const control = only(view.container as unknown as HTMLElementLike, "input");
      expect(control.value).toMatch(/^2026-12-14T09:30:05/);
      expect(control.getAttribute("min")).toBe("2026-11-30T17:00");
      expect(control.getAttribute("max")).toBe("2026-12-31T16:59");
      expect(control.getAttribute("step")).toBe("1");
    });
    const zoneOffset = (wall: string) => (wall.startsWith("2026-07") ? -240 : -300);
    const { view } = await draw(datetime({ value: "2026-07-01T16:30Z", min: "not an instant" }), {
      timeZone: "America/New_York",
      zoneOffset,
    });
    const control = only(view.container as unknown as HTMLElementLike, "input");
    expect(control.value).toBe("2026-07-01T12:30");
    expect(control.hasAttribute("min")).toBe(false);
  });

  it("sends nothing but an empty answer when the visitor clears it", async () => {
    const { of } = await picked("", {}, { value: "2026-12-14T16:30Z" });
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

  async function drawn(fields: Record<string, unknown>) {
    const result = await draw(choice(fields));
    const root = result.view.container as unknown as HTMLElementLike;
    return { ...result, fieldset: byKey(root, "card_type") as HTMLElementLike };
  }

  async function sent(of: (op: string) => Recorded[]) {
    fireEvent.click(screen.getByText("Continue"));
    await settled();
    return of("submit")[0]?.request.responses;
  }

  it("is a fieldset of radio buttons under its legend, the presented value chosen, an option's description beside it", async () => {
    const { fieldset, of } = await drawn({ style: "radio", value: "standard", required: true });
    expect(fieldset.tagName).toBe("FIELDSET");
    expect(fieldset.getAttribute("data-riddler-select")).toBe("one");
    expect(only(fieldset, "legend").textContent).toBe("Which card?");
    const radios = fieldset.querySelectorAll('input[type="radio"]');
    expect(radios.length).toBe(3);
    expect(radios[0]?.checked).toBe(true);
    expect(radios[0]?.hasAttribute("required")).toBe(true);
    const description = only(fieldset, '[data-riddler-option-description="student"]');
    expect(description.textContent).toBe("For patrons in full-time education");
    expect(radios[2]?.getAttribute("aria-describedby")).toBe(description.id);
    fireEvent.click(radios[2] as never);
    expect(await sent(of)).toEqual({ card_type: "student" });
  });

  it("draws checkboxes under many and sends the options ticked", async () => {
    const { fieldset, of } = await drawn({
      select: "many",
      style: "checkboxes",
      value: ["family"],
      min_selections: 1,
      max_selections: 2,
    });
    expect(fieldset.getAttribute("data-riddler-min-selections")).toBe("1");
    expect(fieldset.getAttribute("data-riddler-max-selections")).toBe("2");
    const boxes = fieldset.querySelectorAll('input[type="checkbox"]');
    expect(boxes[1]?.checked).toBe(true);
    fireEvent.click(boxes[0] as never);
    fireEvent.click(boxes[1] as never);
    fireEvent.click(boxes[2] as never);
    expect(await sent(of)).toEqual({ card_type: ["standard", "student"] });
  });

  it("marks each option a chip under the chips hint", async () => {
    const { fieldset } = await drawn({ style: "chips" });
    expect(fieldset.getAttribute("data-riddler-style")).toBe("chips");
    const option = only(fieldset, '[data-riddler-option="family"]');
    expect(option.getAttribute("class")).toBe("riddler-option riddler-chip");
  });

  it("is a select opening on an empty option under the dropdown hint, with the descriptions listed after it", async () => {
    const { fieldset, of } = await drawn({ style: "dropdown" });
    const select = only(fieldset, "select");
    expect(select.querySelectorAll("option").length).toBe(4);
    expect(select.getAttribute("aria-labelledby")).toBe(only(fieldset, "legend").id);
    const list = only(fieldset, "dl[data-riddler-option-descriptions]");
    expect(list.querySelectorAll("dd").length).toBe(1);
    fireEvent.change(select as never, { target: { value: "family" } });
    expect(await sent(of)).toEqual({ card_type: "family" });
  });

  it("is a select multiple under many and the list hint", async () => {
    const { fieldset, of } = await drawn({ select: "many", style: "list" });
    const select = only(fieldset, "select");
    expect(select.hasAttribute("multiple")).toBe(true);
    const all = select.querySelectorAll("option") as ArrayLike<
      HTMLElementLike & { selected: boolean }
    >;
    (all[0] as { selected: boolean }).selected = true;
    (all[2] as { selected: boolean }).selected = true;
    fireEvent.change(select as never);
    expect(await sent(of)).toEqual({ card_type: ["standard", "student"] });
  });

  it("is a text input bound to a datalist of the options under the searchable hint", async () => {
    const { fieldset, of } = await drawn({ searchable: true, accessible_label: "Card" });
    expect(fieldset.getAttribute("data-riddler-searchable")).toBe("true");
    const search = only(fieldset, "input.riddler-search");
    expect(search.getAttribute("autocomplete")).toBe("off");
    expect(search.getAttribute("aria-label")).toBe("Card");
    expect(search.hasAttribute("aria-labelledby")).toBe(false);
    const list = only(fieldset, "datalist");
    expect(search.getAttribute("list")).toBe(list.id);
    expect(list.querySelectorAll("option").length).toBe(3);
    fireEvent.change(search as never, { target: { value: "family" } });
    expect(await sent(of)).toEqual({ card_type: "family" });
  });
});

describe("a boolean question", () => {
  it("is a checkbox that sends true or false", async () => {
    const { view, of } = await draw(
      screenWith([
        {
          key: "lending_rules",
          type: "boolean_question",
          label: "I agree to the lending rules",
          required: true,
        },
        continueButton,
      ]),
    );
    const wrapper = byKey(
      view.container as unknown as HTMLElementLike,
      "lending_rules",
    ) as HTMLElementLike;
    const box = only(wrapper, 'input[type="checkbox"]');
    expect(box.checked).toBe(false);
    expect(box.hasAttribute("required")).toBe(true);
    fireEvent.click(box as never);
    fireEvent.click(screen.getByText("Continue"));
    await settled();
    expect(of("submit")[0]?.request.responses).toEqual({ lending_rules: true });
  });
});

describe("a secret question", () => {
  const secret = (fields: Record<string, unknown> = {}) =>
    screenWith([
      {
        key: "library_pin",
        type: "secret_question",
        label: "Choose a PIN",
        held: false,
        required: true,
        ...fields,
      },
      continueButton,
    ]);

  it("is a password input with autocomplete off whose value is what the visitor typed, cleared after the submit", async () => {
    const { view, of } = await draw(secret());
    const input = only(view.container as unknown as HTMLElementLike, 'input[type="password"]');
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.value).toBe("");
    fireEvent.change(input as never, { target: { value: "4321" } });
    expect(input.value).toBe("4321");
    fireEvent.click(screen.getByText("Continue"));
    await settled();
    expect(of("submit")[0]?.request.responses).toEqual({ library_pin: "4321" });
    expect(input.value).toBe("");
  });

  // Sabotage: filling the input from the presented element turns this red.
  it("never draws a value the server presented", async () => {
    const { view } = await draw(secret({ held: true, value: "from-the-server" }));
    const root = view.container as unknown as HTMLElementLike;
    expect(root.querySelector('input[type="password"]')).toBeNull();
    expect(root.textContent).not.toContain("from-the-server");
    cleanup();
    // The core refuses an answer that carries a secret's value outright;
    // drawn directly, the default ignores it too.
    const element = {
      key: "library_pin",
      type: "secret_question",
      label: "PIN",
      held: false,
      value: "from-the-server",
    };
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
    const input = only(drawn.container as unknown as HTMLElementLike, 'input[type="password"]');
    expect(input.value).toBe("");
    expect(input.hasAttribute("value")).toBe(true);
  });

  it("shows the held text where a value is held, the package's or the host's, and is then not required", async () => {
    let { view } = await draw(secret({ held: true }));
    let held = only(view.container as unknown as HTMLElementLike, "[data-riddler-held]");
    expect(held.textContent).toBe("A value is held.");
    const input = only(view.container as unknown as HTMLElementLike, 'input[type="password"]');
    expect(input.hasAttribute("required")).toBe(false);
    expect(input.getAttribute("aria-describedby")).toBe(held.id);
    cleanup();
    ({ view } = await draw(secret({ held: true }), { heldText: "Your PIN is set." }));
    held = only(view.container as unknown as HTMLElementLike, "[data-riddler-held]");
    expect(held.textContent).toBe("Your PIN is set.");
  });
});

describe("a button", () => {
  it("is drawn only for an outcome the moves list, and presses its outcome", async () => {
    const { view, of } = await draw(
      screenWith(
        [
          { ...continueButton, style: "primary", validates: false },
          { key: "details_skip", label: "Skip", outcome: "skipped", type: "button" },
        ],
        { outcomes: ["details_submitted"] },
      ),
    );
    const root = view.container as unknown as HTMLElementLike;
    const button = byKey(root, "details_continue") as HTMLElementLike;
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("data-riddler-outcome")).toBe("details_submitted");
    expect(button.getAttribute("data-riddler-validates")).toBe("false");
    expect(button.getAttribute("data-riddler-style")).toBe("primary");
    expect(byKey(root, "details_skip")).toBeNull();
    fireEvent.click(button as never);
    await settled();
    expect(of("submit")[0]?.request.outcome).toBe("details_submitted");
  });
});

describe("a group and a row", () => {
  const answer = screenOf("registration-start.json") as Screen;

  it("draw a titled group as a fieldset with a legend and its style, a row as a div with its align, its children with their weights, in order", async () => {
    const { view } = await draw(answer);
    const root = view.container as unknown as HTMLElementLike;
    const group = byKey(root, "address_group") as HTMLElementLike;
    expect(group.tagName).toBe("FIELDSET");
    expect(group.getAttribute("data-riddler-style")).toBe("card");
    expect(group.children[0]?.tagName).toBe("LEGEND");
    expect(group.children[0]?.textContent).toBe("Your address");
    const row = group.children[1] as HTMLElementLike;
    expect(row.tagName).toBe("DIV");
    expect(row.getAttribute("data-riddler-element")).toBe("row");
    expect(row.getAttribute("data-riddler-align")).toBe("end");
    expect(row.hasAttribute("data-riddler-justify")).toBe(false);
    expect(row.children[0]?.getAttribute("data-riddler-key")).toBe("city");
    expect(row.children[0]?.getAttribute("data-riddler-weight")).toBe("2");
    expect(row.children[1]?.getAttribute("data-riddler-key")).toBe("postal_code");
    expect(row.children[1]?.getAttribute("data-riddler-weight")).toBe("1");
  });

  it("draw an untitled group as a div, and a row's justify", async () => {
    const { view } = await draw(
      screenWith([
        {
          key: "plain_group",
          type: "group",
          style: "plain",
          elements: [
            {
              key: "name_row",
              type: "row",
              justify: "space_between",
              elements: [{ key: "given_name", type: "text_question", label: "Given name" }],
            },
          ],
        },
      ]),
    );
    const root = view.container as unknown as HTMLElementLike;
    const group = byKey(root, "plain_group") as HTMLElementLike;
    expect(group.tagName).toBe("DIV");
    expect(group.getAttribute("data-riddler-style")).toBe("plain");
    expect(byKey(group, "name_row")?.getAttribute("data-riddler-justify")).toBe("space_between");
    expect(byKey(group, "given_name")).not.toBeNull();
  });
});

describe("the Journey component", () => {
  it("lays a screen out: its section, title, progress, elements and Back, with the host's class", async () => {
    const { view, of } = await draw(
      screenWith([{ key: "details_intro", type: "text", text: "Hello." }, continueButton], {
        title: "Your details",
        back: true,
        progress: { step: 2, of: 5 },
      }),
      { className: "patron-form" },
    );
    const root = view.container as unknown as HTMLElementLike;
    const section = only(root, "section");
    expect(section.getAttribute("class")).toBe("riddler-screen patron-form");
    const title = only(section, "h1[data-riddler-title]");
    expect(title.textContent).toBe("Your details");
    expect(section.getAttribute("aria-labelledby")).toBe(title.id);
    const progress = only(section, "progress");
    expect(progress.getAttribute("value")).toBe("2");
    expect(progress.getAttribute("max")).toBe("5");
    expect(progress.textContent).toBe("2 / 5");
    expect(progress.getAttribute("aria-label")).toBe("Progress");
    expect(
      only(section, "[data-riddler-elements]").querySelector('[data-riddler-key="details_intro"]'),
    ).not.toBeNull();
    const back = only(section, "button[data-riddler-back]");
    expect(back.textContent).toBe("Back");
    fireEvent.click(back as never);
    await settled();
    expect(of("back").length).toBe(1);
  });

  it("takes the host's Back label and progress label, and offers no Back and no progress where the answer has none", async () => {
    let { view } = await draw(
      screenWith([continueButton], { back: true, progress: { step: 1, of: 3 } }),
      { backLabel: "Previous", progressLabel: "Step" },
    );
    let root = view.container as unknown as HTMLElementLike;
    expect(only(root, "[data-riddler-back]").textContent).toBe("Previous");
    expect(only(root, "progress").getAttribute("aria-label")).toBe("Step");
    expect(only(root, "section").getAttribute("class")).toBe("riddler-screen");
    cleanup();
    ({ view } = await draw(screenWith([continueButton])));
    root = view.container as unknown as HTMLElementLike;
    expect(root.querySelector("[data-riddler-back]")).toBeNull();
    expect(root.querySelector("progress")).toBeNull();
    expect(root.querySelector("h1")).toBeNull();
  });

  const finding = (fields: Partial<JourneyFinding>): JourneyFinding => ({
    code: "response.required",
    message: "is required",
    field: null,
    elementKey: null,
    position: null,
    authorMessage: null,
    ...fields,
  });

  // Sabotage: dropping a finding from the element it names turns this red.
  // Sabotage: a default that returns nothing for an element it does not draw drops its findings.
  it("keeps the findings of an element a default does not draw, in that element's place", async () => {
    const answer = screenWith([
      { key: "rules_link", type: "link", href: "http://library.example/rules", label: "Rules" },
      continueButton,
    ]);
    const findings = [
      finding({ elementKey: "rules_link", authorMessage: "Read the rules first." }),
    ];
    const { view } = await draw(answer, {}, { journey: "journey-1", answer: null, findings });
    await act(async () => {
      fireEvent.click(screen.getByText("Continue"));
    });
    await settled();
    const root = view.container as unknown as HTMLElementLike;
    expect(byKey(root, "rules_link")).toBeNull();
    const drawn = Array.from(root.querySelectorAll("[data-riddler-finding]"));
    expect(drawn.map((node) => node.textContent)).toEqual(["Read the rules first."]);
  });

  it("draws a finding beside the element it names, at any depth, and the rest above the screen with role alert", async () => {
    const answer = screenOf("registration-start.json") as Screen;
    const findings = [
      finding({
        elementKey: "postal_code",
        code: "response.format",
        authorMessage: "Write the postal code as on your bill.",
      }),
      finding({ elementKey: "first_name" }),
      finding({
        elementKey: null,
        code: "check.whole_screen",
        message: "The screen fails a check",
      }),
      finding({
        elementKey: "nowhere",
        code: "check.other",
        authorMessage: "  ",
        message: "Something else",
      }),
    ];
    const { view } = await draw(answer, {}, { journey: "journey-1", answer: null, findings });
    await act(async () => {
      fireEvent.click(screen.getByText("Continue"));
    });
    await settled();
    const root = view.container as unknown as HTMLElementLike;
    const postal = byKey(root, "postal_code") as HTMLElementLike;
    expect(postal.querySelectorAll("[data-riddler-finding]").length).toBe(1);
    const near = only(postal, "[data-riddler-finding]");
    expect(near.textContent).toBe("Write the postal code as on your bill.");
    expect(near.hasAttribute("role")).toBe(false);
    const input = only(postal, "input");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(near.id);
    expect(
      only(byKey(root, "first_name") as HTMLElementLike, "[data-riddler-finding]").textContent,
    ).toBe("is required");
    const section = only(root, "section");
    const above = within(section as never).getAllByRole("alert") as unknown as HTMLElementLike[];
    expect(above.map((node) => node.textContent)).toEqual([
      "The screen fails a check",
      "Something else",
    ]);
    expect(section.getAttribute("aria-describedby")).toBe(above.map((node) => node.id).join(" "));
  });

  it("a recorded refusal's finding is drawn beside its question", async () => {
    const answer = screenOf("registration-start.json") as Screen;
    const refused = fixture<JourneyPayload>("registration-details-refused.json");
    const { view } = await draw(answer, {}, refused);
    fireEvent.click(screen.getByText("Continue"));
    await settled();
    const birth = byKey(
      view.container as unknown as HTMLElementLike,
      "birth_date",
    ) as HTMLElementLike;
    expect(only(birth, "[data-riddler-finding]").textContent).toBe(
      "A date of birth cannot be in the future.",
    );
  });

  // Sabotage: disabling Back on a blocked screen turns this red.
  it("on a blocked screen draws the notice, every button disabled and naming it, and Back still enabled", async () => {
    const answer = screenOf("unknown-element.json") as Screen;
    const blocked = { ...answer, moves: { ...answer.moves, back: true } };
    const { view, of } = await draw(blocked);
    const root = view.container as unknown as HTMLElementLike;
    const notice = only(root, "[data-riddler-unknown]");
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.getAttribute("data-riddler-unknown")).toBe("branch_map");
    expect(notice.textContent).toBe(
      "Part of this screen cannot be shown here, so it cannot be sent.",
    );
    expect(byKey(root, "branch_map")).toBeNull();
    const button = byKey(root, "onboarding_branch_continue") as HTMLElementLike;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("data-riddler-blocked")).toBe(notice.id);
    expect(button.getAttribute("aria-describedby")).toBe(notice.id);
    const back = only(root, "[data-riddler-back]");
    expect(back.disabled).toBe(false);
    fireEvent.click(back as never);
    await settled();
    expect(of("back").length).toBe(1);
    expect(of("submit").length).toBe(0);
  });

  it("draws the host's notice text, and a finding naming an undrawn element above the screen", async () => {
    const answer = screenOf("unknown-element.json") as Screen;
    const blocked = { ...answer, moves: { ...answer.moves, back: true } };
    const findings = [
      finding({
        elementKey: "branch_map",
        code: "check.map",
        authorMessage: "Pick a spot on the map.",
      }),
    ];
    const { view } = await draw(
      blocked,
      { unknownText: "This screen needs the staff app." },
      { journey: "journey-1", answer: null, findings },
    );
    const root = view.container as unknown as HTMLElementLike;
    expect(only(root, "[data-riddler-unknown]").textContent).toBe(
      "This screen needs the staff app.",
    );
    fireEvent.click(only(root, "[data-riddler-back]") as never);
    await settled();
    const alerts = within(only(root, "section") as never).getAllByRole(
      "alert",
    ) as unknown as HTMLElementLike[];
    expect(alerts.map((node) => node.textContent)).toEqual(["Pick a spot on the map."]);
  });

  it("counts a type the host's map leaves without a component as one it does not draw", async () => {
    const answer = screenOf("unknown-element.json") as Screen;
    const { view } = await draw(answer, { components: { branch_map: undefined } });
    const root = view.container as unknown as HTMLElementLike;
    expect(only(root, "[data-riddler-unknown]").getAttribute("data-riddler-unknown")).toBe(
      "branch_map",
    );
    expect((byKey(root, "onboarding_branch_continue") as HTMLElementLike).disabled).toBe(true);
  });

  it("draws a registered host type's element and no notice", async () => {
    const answer = screenOf("home-branch-with-set.json") as Screen;
    const Picker = (props: ElementProps<JourneyElement>): ReactNode =>
      createElement("div", { "data-host": (props.element as { key: string }).key });
    const { view } = await draw(answer, {
      components: { branch_picker: Picker },
      sets: ["library.registration/1"],
    });
    const root = view.container as unknown as HTMLElementLike;
    expect(root.querySelector('[data-host="home_branch"]')).not.toBeNull();
    expect(root.querySelector("[data-riddler-unknown]")).toBeNull();
  });

  it("draws the notice alone for the waiting answer the server gives a screen the client does not draw", async () => {
    const waiting = fixture<JourneyAnswer>("home-branch-without-set.json");
    const { view } = await draw(waiting, { className: "patron-form" });
    const root = view.container as unknown as HTMLElementLike;
    const section = only(root, "section");
    expect(section.getAttribute("class")).toBe("riddler-screen patron-form");
    expect(only(section, "[data-riddler-unknown]").textContent).toBe(
      "Part of this screen cannot be shown here, so it cannot be sent.",
    );
    expect(root.querySelector("[data-riddler-back]")).toBeNull();
  });

  it("draws nothing for a waiting answer it polls, for done and for a refusal", async () => {
    for (const file of ["onboarding-waiting.json", "onboarding-waiting-done.json"]) {
      const { view } = await draw(fixture<JourneyAnswer>(file));
      expect((view.container as unknown as HTMLElementLike).children.length, file).toBe(0);
      cleanup();
    }
    const refusing = {
      start: () => Promise.reject(new Error("no")),
      read: () => Promise.reject(new Error("no")),
      submit: () => Promise.reject(new Error("no")),
      back: () => Promise.reject(new Error("no")),
    } as unknown as JourneyTransport;
    const view = render(createElement(Journey, { transport: refusing, journey: "journey-1" }));
    await settled();
    expect((view.container as unknown as HTMLElementLike).children.length).toBe(0);
  });
});

describe("polling a waiting Journey", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // Sabotage: `Journey` handing the hook its props without `polling` turns this red.
  it("is done on the numbers Journey is passed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const waiting = fixture<JourneyAnswer>("onboarding-waiting.json");
    const polling = { floorMs: 2000, capMs: 4000, nullHintMs: 2500 };
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    for (const [retryAfterMs, wait] of [
      [10, 2000],
      [9000, 4000],
      [null, 2500],
    ] as const) {
      const fake = await draw({ ...waiting, retryAfterMs } as JourneyAnswer, { polling });
      await advance(wait - 1);
      expect(fake.of("read")).toHaveLength(1);
      await advance(1);
      expect(fake.of("read")).toHaveLength(2);
      fake.view.unmount();
    }
  });
});
