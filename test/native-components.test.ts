// @vitest-environment jsdom

// The React Native binding's default components and its `Journey` component
// (ADR-0001, Decisions 5 to 8 and 14, and the Note of 2026-12-11 on the DOM
// components), rendered in jsdom with `react-native` aliased to
// react-native-web (vitest.config.ts).

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { AppState, Linking } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RiddlerElement } from "../src/core/elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyPayload } from "../src/core/envelope.js";
import type { ElementProps } from "../src/hooks/types.js";
import * as native from "../src/native/index.js";
import * as dom from "../src/react/index.js";
import { fixture, screenWith, settled, transportFor } from "./native-helpers.js";

const { defaultComponents, Journey } = native;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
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

const continueButton = {
  type: "button",
  key: "details_next",
  label: "Continue",
  outcome: "details_submitted",
};

describe("both entry points", () => {
  // Sabotage: dropping `useJourney` from either binding's index turns this red.
  it("export a useJourney built from the shared hook", () => {
    expect(typeof dom.useJourney).toBe("function");
    expect(typeof native.useJourney).toBe("function");
    expect(dom.useJourney).not.toBe(native.useJourney);
  });

  it("export defaultComponents and Journey under the same names", () => {
    expect(typeof native.Journey).toBe("function");
    expect(native.Journey).not.toBe(dom.Journey);
    expect(Object.keys(native.defaultComponents).sort()).toEqual(
      Object.keys(dom.defaultComponents).sort(),
    );
    expect(Object.isFrozen(native.defaultComponents)).toBe(true);
  });
});

describe("the display elements", () => {
  it("draws a heading as a header with its accessible label", async () => {
    await draw(
      screenWith([
        {
          type: "heading",
          key: "intro",
          text: "Your details",
          level: 2,
          accessible_label: "Step one",
        },
      ]),
    );
    const heading = screen.getByRole("heading");
    expect(heading.textContent).toBe("Your details");
    expect(heading.getAttribute("aria-label")).toBe("Step one");
  });

  it("draws no heading with no text or a level outside one to six", async () => {
    await draw(
      screenWith([
        { type: "heading", key: "a", text: " ", level: 1 },
        { type: "heading", key: "b", text: "Seven", level: 7 },
      ]),
    );
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("draws a text as its words", async () => {
    await draw(screenWith([{ type: "text", key: "note", text: "Bring a photo id." }]));
    expect(screen.getByText("Bring a photo id.")).toBeTruthy();
  });

  it("draws an https image labelled by its accessible label, else its alt", async () => {
    await draw(
      screenWith([
        { type: "image", key: "card", src: "https://library.example/card.png", alt: "A card" },
        {
          type: "image",
          key: "logo",
          src: "https://library.example/logo.png",
          alt: "Logo",
          accessible_label: "The library's logo",
        },
      ]),
    );
    const images = Array.from(document.querySelectorAll('[role="img"]'));
    expect(images.map((image) => image.getAttribute("aria-label"))).toEqual([
      "A card",
      "The library's logo",
    ]);
  });

  it("draws no image whose source the URL rule refuses, and a host-relative one only with baseUrl", async () => {
    const elements = [
      { type: "image", key: "bad", src: "javascript:alert(1)", alt: "Bad" },
      { type: "image", key: "plain", src: "http://library.example/x.png", alt: "Plain" },
      { type: "image", key: "local", src: "/card.png", alt: "Local" },
    ];
    await draw(screenWith(elements));
    expect(document.querySelectorAll('[role="img"]')).toHaveLength(0);
    cleanup();
    await draw(screenWith(elements), { baseUrl: "https://library.example" });
    const images = Array.from(document.querySelectorAll('[role="img"]'));
    expect(images.map((image) => image.getAttribute("aria-label"))).toEqual(["Local"]);
  });

  it("draws a divider", async () => {
    const { view } = await draw(
      screenWith([{ type: "divider", key: "rule", accessible_label: "Section break" }]),
    );
    expect(view.container.querySelector('[aria-label="Section break"]')).not.toBeNull();
  });
});

describe("a link", () => {
  it("opens an https href through Linking when pressed", async () => {
    const opened = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await draw(
      screenWith([
        {
          type: "link",
          key: "rules",
          label: "Borrowing rules",
          href: "https://library.example/rules",
        },
      ]),
    );
    const link = screen.getByRole("link");
    expect(link.textContent).toBe("Borrowing rules");
    fireEvent.click(link);
    expect(opened).toHaveBeenCalledWith("https://library.example/rules");
  });

  it("opens a host-relative href resolved against baseUrl", async () => {
    const opened = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await draw(screenWith([{ type: "link", key: "rules", label: "Rules", href: "/rules" }]), {
      baseUrl: "https://library.example/app",
    });
    fireEvent.click(screen.getByRole("link"));
    expect(opened).toHaveBeenCalledWith("https://library.example/rules");
  });

  it("ignores a refusal from Linking", async () => {
    const opened = vi.spyOn(Linking, "openURL").mockRejectedValue(new Error("no handler"));
    await draw(
      screenWith([{ type: "link", key: "rules", label: "Rules", href: "https://library.example" }]),
    );
    fireEvent.click(screen.getByRole("link"));
    await settled();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  // Sabotage: drawing a link without `linkTarget` opens a javascript: href.
  it("draws nothing pressable for an href the URL rule refuses", async () => {
    const opened = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const { view } = await draw(
      screenWith([
        { type: "link", key: "a", label: "Script", href: "javascript:alert(1)" },
        { type: "link", key: "b", label: "Plain", href: "http://library.example" },
        { type: "link", key: "c", label: "Local", href: "/rules" },
        { type: "link", key: "d", label: " ", href: "https://library.example" },
      ]),
    );
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    for (const text of ["Script", "Plain", "Local"]) {
      expect(screen.queryByText(text)).toBeNull();
    }
    for (const node of Array.from(view.container.querySelectorAll("*"))) fireEvent.click(node);
    expect(opened).not.toHaveBeenCalled();
  });
});

describe("a button", () => {
  it("submits its outcome when pressed", async () => {
    const fake = await draw(screenWith([continueButton]));
    const button = screen.getByRole("button");
    expect(button.textContent).toBe("Continue");
    expect(button.getAttribute("aria-disabled")).toBeNull();
    await act(async () => {
      fireEvent.click(button);
    });
    await settled();
    expect(fake.of("submit")).toHaveLength(1);
    expect(fake.of("submit")[0]?.request.outcome).toBe("details_submitted");
  });

  it("draws no button whose outcome the screen does not offer", async () => {
    await draw(screenWith([{ ...continueButton, outcome: "elsewhere" }]));
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("a group and a row", () => {
  it("draws a group's title as a header and its elements inside it", async () => {
    await draw(
      screenWith([
        {
          type: "group",
          key: "name_card",
          title: "Name on your card",
          style: "card",
          elements: [{ type: "text", key: "hint", text: "As it should be printed." }],
        },
      ]),
    );
    const title = screen.getByRole("heading");
    expect(title.textContent).toBe("Name on your card");
    expect(title.parentElement?.textContent).toContain("As it should be printed.");
  });

  it("lays a row out as a row with its align and justify, and a child's weight as flex", async () => {
    const { view } = await draw(
      screenWith([
        {
          type: "row",
          key: "name_row",
          align: "center",
          justify: "space_between",
          elements: [
            { type: "text", key: "given", text: "Given", weight: 1 },
            { type: "text", key: "family", text: "Family", weight: 2 },
            { type: "text", key: "plain", text: "Plain" },
          ],
        },
      ]),
    );
    const row = screen.getByText("Given").parentElement as HTMLElement;
    const style = getComputedStyle(row);
    expect(style.flexDirection).toBe("row");
    expect(style.alignItems).toBe("center");
    expect(style.justifyContent).toBe("space-between");
    expect(getComputedStyle(screen.getByText("Given")).flexGrow).toBe("1");
    expect(getComputedStyle(screen.getByText("Family")).flexGrow).toBe("2");
    expect(getComputedStyle(screen.getByText("Plain")).flexGrow).not.toBe("2");
    expect(view.container.textContent).toContain("Plain");
  });

  it("leaves a row's align and justify to React Native where they are not riddler's", async () => {
    await draw(
      screenWith([
        {
          type: "row",
          key: "r",
          align: "baseline",
          justify: "around",
          elements: [{ type: "text", key: "t", text: "Alone" }],
        },
      ]),
    );
    const row = screen.getByText("Alone").parentElement as HTMLElement;
    expect(getComputedStyle(row).flexDirection).toBe("row");
    expect(getComputedStyle(row).justifyContent).not.toBe("around");
  });
});

describe("the screen", () => {
  it("draws its title as a header and its progress", async () => {
    await draw(
      screenWith([continueButton], { title: "Your details", progress: { step: 2, of: 5 } }),
    );
    expect(screen.getAllByRole("heading")[0]?.textContent).toBe("Your details");
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-label")).toBe("Progress");
    expect(bar.textContent).toBe("2 / 5");
  });

  it("draws no progress where the answer carries none", async () => {
    await draw(screenWith([continueButton]));
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("takes the host's texts for the notice, Back and progress", async () => {
    await draw(
      screenWith([{ type: "branch_map", key: "map" }, continueButton], {
        back: true,
        progress: { step: 1, of: 3 },
      }),
      {
        unknownText: "This screen needs the staff app.",
        backLabel: "Previous",
        progressLabel: "Step",
      },
    );
    expect(screen.getByText("This screen needs the staff app.")).toBeTruthy();
    expect(screen.getByText("Previous")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-label")).toBe("Step");
  });

  it("offers Back where moves.back is true, and goes back when pressed", async () => {
    const fake = await draw(screenWith([], { back: true, outcomes: [] }));
    const back = screen.getByRole("button");
    expect(back.textContent).toBe("Back");
    await act(async () => {
      fireEvent.click(back);
    });
    await settled();
    expect(fake.of("back")).toHaveLength(1);
  });

  it("offers no Back where moves.back is false", async () => {
    await draw(screenWith([], { outcomes: [] }));
    expect(screen.queryByText("Back")).toBeNull();
  });
});

describe("a blocked screen", () => {
  const blockedScreen = screenWith(
    [
      { type: "heading", key: "h", text: "Your branch", level: 1 },
      { type: "branch_map", key: "map" },
      continueButton,
    ],
    { back: true },
  );

  // Sabotage: drawing Back disabled on a blocked screen turns this red.
  it("draws the notice, every button disabled and Back still enabled", async () => {
    const fake = await draw(blockedScreen);
    expect(
      screen.getByText("Part of this screen cannot be shown here, so it cannot be sent."),
    ).toBeTruthy();
    expect(screen.getByText("Your branch")).toBeTruthy();
    const [submit, back] = screen.getAllByRole("button");
    expect(submit?.textContent).toBe("Continue");
    expect(submit?.getAttribute("aria-disabled")).toBe("true");
    expect(back?.textContent).toBe("Back");
    expect(back?.getAttribute("aria-disabled")).toBeNull();
    await act(async () => {
      fireEvent.click(submit as HTMLElement);
      fireEvent.click(back as HTMLElement);
    });
    await settled();
    expect(fake.of("submit")).toHaveLength(0);
    expect(fake.of("back")).toHaveLength(1);
  });

  it("draws the notice alone for the waiting answer of a screen the client does not draw", async () => {
    const { view } = await draw(fixture<JourneyAnswer>("home-branch-without-set.json"));
    expect(view.container.textContent).toBe(
      "Part of this screen cannot be shown here, so it cannot be sent.",
    );
  });

  it("draws nothing for a waiting answer that is polled, or for done", async () => {
    const { view } = await draw(fixture<JourneyAnswer>("onboarding-waiting.json"));
    expect(view.container.textContent).toBe("");
    cleanup();
    const done = await draw(fixture<JourneyAnswer>("onboarding-done.json"));
    expect(done.view.container.textContent).toBe("");
  });
});

describe("findings", () => {
  // Sabotage: dropping a finding from the element it names turns this red.
  it("are drawn beside the element they name, showing the author's message first", async () => {
    const answer = screenWith([
      {
        type: "group",
        key: "card",
        elements: [{ type: "text", key: "note", text: "Bring a photo id." }],
      },
      continueButton,
    ]);
    const payload: JourneyPayload = {
      journey: "journey-1",
      answer: null,
      findings: [
        finding("note", "is invalid", "Check the note."),
        finding("details_next", "cannot continue"),
        finding(null, "Something on this screen is wrong."),
        finding("nowhere", "names nothing drawn"),
      ],
    };
    await draw(answer, {}, payload);
    await act(async () => {
      fireEvent.click(screen.getByText("Continue"));
    });
    await settled();
    const beside = screen.getByText("Check the note.");
    expect(screen.queryByText("is invalid")).toBeNull();
    expect(beside.getAttribute("role")).toBeNull();
    expect(beside.parentElement?.textContent).toContain("Bring a photo id.");
    const button = screen.getByText("cannot continue");
    expect(button.getAttribute("role")).toBeNull();
    expect(button.parentElement?.textContent).toContain("Continue");
    const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent);
    expect(alerts).toEqual(["Something on this screen is wrong.", "names nothing drawn"]);
  });

  it("of an element nothing draws are drawn with the screen's own", async () => {
    const answer = screenWith([{ type: "branch_map", key: "map" }, continueButton], { back: true });
    const payload: JourneyPayload = {
      journey: "journey-1",
      answer: null,
      findings: [finding("map", "pick a branch")],
    };
    await draw(answer, {}, payload);
    await act(async () => {
      fireEvent.click(screen.getByText("Back"));
    });
    await settled();
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      "pick a branch",
    ]);
  });

  it("of an element a default does not draw are drawn in its place", async () => {
    const answer = screenWith(
      [
        { type: "link", key: "bad", label: "Bad", href: "javascript:alert(1)", weight: 1 },
        { type: "image", key: "img", src: "http://x", alt: "x" },
        { type: "heading", key: "h", text: "", level: 1 },
        { ...continueButton, outcome: "elsewhere" },
        { type: "link", key: "quiet", label: "Quiet", href: "javascript:alert(1)" },
      ],
      { back: true },
    );
    const payload: JourneyPayload = {
      journey: "journey-1",
      answer: null,
      findings: [
        finding("bad", "link refused"),
        finding("img", "image refused"),
        finding("h", "heading empty"),
        finding("details_next", "no such outcome"),
      ],
    };
    await draw(answer, {}, payload);
    await act(async () => {
      fireEvent.click(screen.getByText("Back"));
    });
    await settled();
    for (const text of ["link refused", "image refused", "heading empty", "no such outcome"]) {
      expect(screen.getByText(text).getAttribute("role")).toBeNull();
    }
    expect(screen.queryByText("Quiet")).toBeNull();
  });
});

describe("the registry", () => {
  it("draws a host's component in place of a default, and a host type", async () => {
    const StaffButton = (
      props: ElementProps<Extract<RiddlerElement, { type: "button" }>>,
    ): ReactNode =>
      createElement(
        "button",
        { type: "button", disabled: props.blocked },
        `Staff ${props.element.label}`,
      );
    const BranchMap = (props: ElementProps): ReactNode =>
      createElement("p", null, `Map ${String(props.element.key)}`);
    await draw(screenWith([{ type: "branch_map", key: "map" }, continueButton]), {
      components: { button: StaffButton, branch_map: BranchMap },
    });
    expect(screen.getByText("Staff Continue")).toBeTruthy();
    expect(screen.getByText("Map map")).toBeTruthy();
    expect(
      screen.queryByText("Part of this screen cannot be shown here, so it cannot be sent."),
    ).toBeNull();
  });

  it("draws a default outside a Journey with no host options", () => {
    const props: ElementProps<Extract<RiddlerElement, { type: "link" }>> = {
      element: { type: "link", key: "l", label: "Rules", href: "/rules" },
      blocked: false,
      findings: [],
      value: undefined,
      setValue: () => {},
      press: () => {},
      children: null,
    };
    render(createElement(defaultComponents.link, props));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("takes the fallback for a type it does not draw, and draws a question beside it", async () => {
    const fake = await draw(
      screenWith([
        { type: "text_question", key: "given_name", label: "Given name" },
        { type: "branch_picker", key: "home_branch", label: "Home branch" },
        continueButton,
      ]),
    );
    expect(screen.getByText("Given name")).toBeTruthy();
    expect(screen.queryByText("Home branch")).toBeNull();
    expect(screen.getByRole("button").getAttribute("aria-disabled")).toBe("true");
    expect(fake.of("read")[0]?.request.supports).toEqual(["riddler.screens/2"]);
  });
});

describe("polling and the app's state", () => {
  const waiting = fixture<JourneyAnswer>("onboarding-waiting.json");

  function fakeAppState(initial: string) {
    let current = initial;
    let listener: ((state: string) => void) | null = null;
    const remove = vi.fn();
    vi.spyOn(AppState, "currentState", "get").mockImplementation(() => current as "active");
    const added = vi.spyOn(AppState, "addEventListener").mockImplementation(((
      _type: string,
      handler: (state: string) => void,
    ) => {
      listener = handler;
      return { remove };
    }) as unknown as typeof AppState.addEventListener);
    return {
      remove,
      added,
      move(state: string) {
        current = state;
        listener?.(state);
      },
    };
  }

  async function advance(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      await settled();
    });
  }

  // Sabotage: dropping the AppState watch from the native useJourney turns this red.
  it("pauses in the background and inactive, and reads once on return", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const app = fakeAppState("active");
    const fake = await draw(waiting);
    expect(fake.of("read")).toHaveLength(1);
    await advance(5000);
    expect(fake.of("read")).toHaveLength(2);
    await act(async () => app.move("background"));
    await advance(60000);
    expect(fake.of("read")).toHaveLength(2);
    await act(async () => app.move("active"));
    await advance(0);
    expect(fake.of("read")).toHaveLength(3);
    await act(async () => app.move("inactive"));
    await advance(60000);
    expect(fake.of("read")).toHaveLength(3);
    await act(async () => app.move("unknown"));
    await advance(60000);
    expect(fake.of("read")).toHaveLength(3);
  });

  // Sabotage: `Journey` handing the hook its props without `polling` turns this red.
  it("polls on the numbers Journey is passed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fakeAppState("active");
    const polling = { floorMs: 2000, capMs: 4000, nullHintMs: 2500 };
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

  it("starts paused when the app is already in the background", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fakeAppState("background");
    const fake = await draw(waiting);
    await advance(60000);
    expect(fake.of("read")).toHaveLength(1);
  });

  it("stops watching once the Journey unmounts", async () => {
    const app = fakeAppState("active");
    const { view } = await draw(waiting);
    expect(app.added).toHaveBeenCalledWith("change", expect.any(Function));
    view.unmount();
    expect(app.remove).toHaveBeenCalledTimes(1);
  });
});
