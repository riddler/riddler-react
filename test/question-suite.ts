// What `useQuestion` holds for a host that lays a screen out itself, run over
// both bindings (ADR-0001, Decisions 8, 11 and 12, and the Note of 2026-12-31
// on the question hook): `question.test.ts` hands it the DOM binding and
// `native-question.test.ts` the React Native one.
//
// The host's screen draws no component of the package. Its questions stay
// mounted while the screen, the Journey and the state machine change under
// them, as a host's own may, and each records every value each of its renders
// was answered, a render React threw away included.
//
// What is typed into a secret question is compared, never printed: a check
// that fails says true or false, and no name holds a typed value.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import {
  type ComponentType,
  createElement,
  Fragment,
  memo,
  type ReactNode,
  StrictMode,
  Suspense,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import * as ReactDOM from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { JourneyElement } from "../src/core/elements.generated.js";
import type { JourneyAnswer } from "../src/core/envelope.js";
import { type JourneySnapshot, whenAnswered } from "../src/core/journey.js";
import { JourneyError, type JourneyTransport, type Responses } from "../src/core/transport.js";
import { ElementList } from "../src/hooks/elements.js";
import type { ElementProps, JourneyHandle, UseJourneyOptions } from "../src/hooks/types.js";
import { internalsOf } from "../src/hooks/use-journey.js";

// What the installed React has and an older one may not. `Activity` arrived in
// 19.2, so no test hides a question with one below that;
// `act` was in react-dom's test utilities before 18.3.
const { Activity } = React as { Activity?: ComponentType<HidingProps> };
const act: typeof React.act =
  (React as { act?: typeof React.act }).act ??
  ((await import("react-dom/test-utils")) as unknown as { act: typeof React.act }).act;

/** The root React 18 still has beside `createRoot`; it draws a change in the call that makes it. */
const { render: renderLegacy, unmountComponentAtNode } = ReactDOM as unknown as {
  render?: (element: ReactNode, container: unknown) => void;
  unmountComponentAtNode?: (container: unknown) => void;
};

interface HidingProps {
  mode: "visible" | "hidden";
  children?: ReactNode;
}

/** The React the run is for: the one `vitest.react-version.config.ts` was handed, or the installed one. */
function expectedReact(): string {
  const { env } = (
    globalThis as unknown as { process: { env: Record<string, string | undefined> } }
  ).process;
  if (env.EXPECTED_REACT) return env.EXPECTED_REACT;
  const manifest = join("node_modules", "react", "package.json");
  return (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version;
}

const never = new Promise<never>(() => {});
/** Suspends while `when` is true, which hides everything beside it in its `Suspense`. */
function Stall(props: { when: boolean }): ReactNode {
  if (props.when) throw never;
  return null;
}

type Hide = (hidden: boolean, child: ReactNode) => ReactNode;
/** Each way this React hides a mounted question without unmounting it. */
const hiders: [string, Hide][] = [
  [
    "a Suspense",
    (hidden, child) =>
      createElement(
        Suspense,
        { fallback: null },
        child,
        createElement(Stall, { key: "stall", when: hidden }),
      ),
  ],
];
if (Activity !== undefined) {
  hiders.push([
    "an Activity",
    (hidden, child) => createElement(Activity, { mode: hidden ? "hidden" : "visible" }, child),
  ]);
}

/** The part of a binding the suite drives, and the host's own input over its primitive. */
export interface Binding {
  useJourney(options: UseJourneyOptions): JourneyHandle;
  useQuestion(
    handle: JourneyHandle,
    element: JourneyElement,
  ): { value: unknown; setValue(value: unknown): void };
  Input(props: { value: string; onText(text: string): void }): ReactNode;
  Journey(props: UseJourneyOptions): ReactNode;
}

type Question = ReturnType<Binding["useQuestion"]>;

const typedPin = ["pin", "typed", "7316"].join("-");
const secondPin = ["pin", "second", "2048"].join("-");
const pins = [typedPin, secondPin];

const pin = { type: "secret_question", key: "library_pin", label: "PIN", held: false };
const firstName = { type: "text_question", key: "first_name", label: "First name" };
const heading = { type: "heading", key: "details_heading", text: "Your details", level: 1 };
const row = { type: "row", key: "address_row", elements: [] };
const asElement = (element: object) => element as unknown as JourneyElement;

function screenOf(key: string, elements: object[] = [heading, firstName, pin], back = true) {
  return {
    __typename: "JourneyScreen",
    screen: { key, title: null },
    elements,
    moves: { outcomes: ["details_submitted"], back },
    progress: null,
    hash: null,
  } as unknown as Extract<JourneyAnswer, { __typename: "JourneyScreen" }>;
}
const details = screenOf("patron_details");
const card = screenOf("card_choice");
const payload = (answer: JourneyAnswer | null, findings: object[] = [], journey = "journey-1") => ({
  journey,
  answer,
  findings,
});
const finding = {
  code: "too_short",
  message: "is too short",
  field: null,
  elementKey: "library_pin",
  position: null,
  authorMessage: null,
};

interface Call {
  operation: string;
  request: Record<string, unknown>;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
}

/** A transport whose calls are recorded and held until the test answers them. */
function heldTransport() {
  const calls: Call[] = [];
  const hold = (operation: string) => (request: Record<string, unknown>) =>
    new Promise((resolve, reject) => {
      calls.push({ operation, request, resolve, reject });
    });
  const transport = Object.fromEntries(
    ["start", "read", "submit", "back", "draft"].map((name) => [name, hold(name)]),
  ) as unknown as JourneyTransport;
  const of = (operation: string) => calls.filter((call) => call.operation === operation);
  const last = (): Call => {
    const call = calls[calls.length - 1];
    if (!call) throw new Error("no call to answer");
    return call;
  };
  const responses = () => of("submit").map((call) => call.request.responses as Responses);
  /** The keys each submit carried a response for. */
  const sentKeys = () => responses().map((sent) => Object.keys(sent));
  return { transport, calls, of, last, responses, sentKeys };
}

async function settled(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

/** True where `value` holds a typed secret anywhere a reader could find it. */
function holdsPin(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value === "string") return pins.some((typed) => value.includes(typed));
  if (typeof value !== "object" || value === null || seen.has(value)) return false;
  seen.add(value);
  if (value instanceof Map || value instanceof Set) return holdsPin([...value], seen);
  return Reflect.ownKeys(value).some(
    (key) => holdsPin(String(key), seen) || holdsPin(Reflect.get(value, key), seen),
  );
}

export function questionSuite(binding: Binding): void {
  const { useJourney, useQuestion, Input, Journey } = binding;
  const doc = (globalThis as unknown as { document: { createElement(tag: string): unknown } })
    .document;
  let root: Root;
  let container: { querySelectorAll(selector: string): ArrayLike<unknown> };
  let consoles: MockInstance[];
  /** What each mounted question was last answered, by the name the test gives it. */
  let shown: Map<string, Question>;
  /** Every value every render was answered, with the screen's place at that render. */
  let renders: { name: string; at: string; answer: unknown; value: unknown }[];
  let handles: JourneyHandle[];

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // The test DOM leaves the last event it dispatched on `event`, by which React
    // 18 ranks an update; a browser holds none between events.
    Object.defineProperty(globalThis, "event", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    container = doc.createElement("div") as typeof container;
    root = createRoot(container as unknown as Parameters<typeof createRoot>[0]);
    shown = new Map();
    renders = [];
    handles = [];
    drawnFrom = null;
    consoles = (["log", "info", "debug", "warn", "error"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    const logged = consoles.reduce((count, spy) => count + spy.mock.calls.length, 0);
    vi.restoreAllMocks();
    // True or false, since what was logged could be a typed value.
    expect(logged === 0).toBe(true);
  });

  const handle = (): JourneyHandle => {
    const latest = handles[handles.length - 1];
    if (!latest) throw new Error("the hook never rendered");
    return latest;
  };
  const at = (one: JourneyHandle): string => {
    const { answer } = one;
    const screen = answer?.__typename === "JourneyScreen" ? answer.screen.key : one.status;
    return `${internalsOf(one)?.snapshot.journey}/${screen}`;
  };

  /** A host's own question: an input over what the hook answers. */
  function Ask(props: { name: string; handle: JourneyHandle; element: object }): ReactNode {
    const { name } = props;
    const question = useQuestion(props.handle, asElement(props.element));
    shown.set(name, question);
    renders.push({
      name,
      at: at(props.handle),
      answer: props.handle.answer,
      value: question.value,
    });
    const { value } = question;
    return createElement(Input, {
      value: typeof value === "string" ? value : "",
      onText: question.setValue,
    });
  }

  type Lay = (one: JourneyHandle) => ReactNode;

  /** The package's own drawing of the PIN, by a component the host registered for it. */
  let drawnFrom: JourneyHandle | null = null;
  function Registered(props: ElementProps): ReactNode {
    const { value, setValue } = props;
    const from = drawnFrom ?? handle();
    shown.set("pin", { value, setValue });
    renders.push({ name: "pin", at: at(from), answer: from.answer, value });
    return null;
  }
  const drawers: [string, Lay, () => Partial<UseJourneyOptions>][] = [
    ["the host draws", (one) => ask(one), () => ({})],
    [
      "the package draws",
      (one) => {
        const { answer: drawn } = one;
        drawnFrom = one;
        if (drawn?.__typename !== "JourneyScreen") return null;
        return createElement(ElementList, { handle: one, elements: drawn.elements });
      },
      () => ({
        components: { secret_question: Registered } as NonNullable<UseJourneyOptions["components"]>,
      }),
    ],
  ];
  /** The host's screen: always mounted, whatever the Journey's status. */
  function Host(props: { options: UseJourneyOptions; lay: Lay }): ReactNode {
    const one = useJourney(props.options);
    handles.push(one);
    return props.lay(one);
  }
  const ask = (one: JourneyHandle, name = "pin", element: object = pin) =>
    createElement(Ask, { key: name, name, handle: one, element });
  const both: Lay = (one) => [ask(one), ask(one, "name", firstName)];

  async function render(options: UseJourneyOptions, lay: Lay = both, strict = false) {
    const host = createElement(Host, { options, lay });
    await act(async () => {
      root.render(strict ? createElement(StrictMode, null, host) : host);
      await settled();
    });
  }
  async function answer(fake: ReturnType<typeof heldTransport>, value: unknown) {
    await act(async () => {
      fake.last().resolve(value);
      await settled();
    });
  }
  async function run(step: () => void) {
    await act(async () => {
      step();
      await settled();
    });
  }
  const type = (name: string, value: unknown) => run(() => shown.get(name)?.setValue(value));
  const submit = () => run(() => handle().submit("details_submitted"));
  const shows = (name: string, value: unknown) => shown.get(name)?.value === value;

  /** A host that keeps its last screen, handle and all, until another is drawn. */
  function keeping(): Lay {
    let kept: JourneyHandle | null = null;
    return (one) => {
      if (kept === null || one.status === "screen") kept = one;
      return ask(kept);
    };
  }

  /** A host that draws from the first screen's handle for good. */
  function pinning(draw: Lay): Lay {
    let pinned: JourneyHandle | null = null;
    return (one) => {
      if (pinned === null && one.answer !== null) pinned = one;
      return draw(pinned ?? one);
    };
  }

  /** `journey-1` drawn on the patron's details, with the PIN typed. */
  async function onDetails(options: Partial<UseJourneyOptions> = {}, lay: Lay = both) {
    const fake = heldTransport();
    const all = { transport: fake.transport, journey: "journey-1", ...options };
    await render(all, lay);
    await answer(fake, details);
    await type("pin", typedPin);
    expect(shows("pin", typedPin)).toBe(true);
    return { fake, options: all };
  }

  /** Holds that no render at `place` was answered a typed PIN, and that there was one. */
  function neverShownAt(place: string) {
    const there = renders.filter((one) => one.at === place && one.name === "pin");
    expect(there.length).toBeGreaterThan(0);
    expect(there.some((one) => holdsPin(one.value))).toBe(false);
  }

  it("runs on the React it is meant for", () => {
    expect([React.version, ReactDOM.version]).toEqual([expectedReact(), expectedReact()]);
  });

  describe("a screen the host lays out", () => {
    // Sabotage: a hook that is not registered with the store turns this red.
    it("submits the secret typed into the host's own input", async () => {
      const fake = heldTransport();
      await render({ transport: fake.transport, journey: "journey-1" }, (one) => ask(one));
      await answer(fake, details);
      const [input] = Array.from(container.querySelectorAll("input")) as { value: string }[];
      if (!input) throw new Error("the host drew no input");
      await run(() => {
        const { set } = Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(input) as object,
          "value",
        ) as PropertyDescriptor;
        set?.call(input, typedPin);
        const { Event } = globalThis as unknown as {
          Event: new (type: string, init: object) => unknown;
        };
        (input as unknown as { dispatchEvent(event: unknown): void }).dispatchEvent(
          new Event("input", { bubbles: true }),
        );
      });
      expect(input.value === typedPin).toBe(true);
      await submit();
      expect(fake.sentKeys()).toHaveLength(1);
      expect(Object.keys(fake.responses()[0] ?? {})).toEqual(["library_pin"]);
      expect(fake.responses()[0]?.library_pin === typedPin).toBe(true);
      await answer(fake, payload(null, [finding]));
      expect(input.value === "").toBe(true);
    });

    // Sabotage: drafting a secret question's value turns this red. The store
    // and the core each leave it out, so both must be made to send it.
    it("keeps the secret out of every snapshot, handle, error and draft, on every path", async () => {
      const { fake } = await onDetails({ drafts: true });
      const snapshots: unknown[] = [];
      internalsOf(handle())?.machine.subscribe(() => {
        snapshots.push(internalsOf(handle())?.machine.getSnapshot());
      });
      expect(fake.of("draft").length).toBe(0);
      await type("name", "Ada");
      expect(fake.of("draft").length).toBe(1);
      await answer(fake, details);
      expect(shows("pin", typedPin)).toBe(true);

      await submit();
      await answer(fake, payload(null, [finding]));
      await type("pin", secondPin);
      await submit();
      await run(() => fake.last().reject(new JourneyError("transport", "no answer")));
      expect(handle().status).toBe("screen");
      await type("pin", typedPin);
      await submit();
      // An adapter that hangs the request it sent on what it rejects with.
      const { request } = fake.last();
      await run(() => fake.last().reject(Object.assign(new Error("lost"), { request })));
      await type("pin", secondPin);
      await submit();
      await run(() => fake.last().reject(new JourneyError("refused", "refused")));
      expect(handle().status).toBe("refused");

      expect(fake.responses().map((sent) => holdsPin(sent))).toEqual([true, true, true, true]);
      const elsewhere = fake.calls.filter((call) => call.operation !== "submit");
      expect(elsewhere.map((call) => holdsPin(call.request))).toEqual(elsewhere.map(() => false));
      expect(snapshots.length).toBeGreaterThan(0);
      expect(holdsPin(snapshots)).toBe(false);
      expect(holdsPin(handles)).toBe(false);
    });

    it("answers a question that is not secret its presented value, then what is entered", async () => {
      const fake = heldTransport();
      await render({ transport: fake.transport, journey: "journey-1" }, (one) => {
        const { answer: drawn } = one;
        if (drawn?.__typename !== "JourneyScreen") return null;
        return drawn.elements.map((element) =>
          ask(one, String((element as { key?: string }).key), element),
        );
      });
      await answer(fake, screenOf("patron_details", [{ ...firstName, value: "Rosa" }, pin]));
      expect(shown.get("first_name")?.value).toBe("Rosa");
      await type("first_name", "Ada");
      expect(shown.get("first_name")?.value).toBe("Ada");
      await run(() => handle().setResponse("first_name", "Grace"));
      expect(shown.get("first_name")?.value).toBe("Grace");
      await run(() => handle().setResponse("library_pin", typedPin));
      expect(shows("library_pin", typedPin)).toBe(true);
      await submit();
      expect(fake.responses()[0]?.first_name).toBe("Grace");
      expect(fake.responses()[0]?.library_pin === typedPin).toBe(true);
    });

    it("answers undefined, and records nothing, for an element that is not a question", async () => {
      const fake = heldTransport();
      const keyless = { type: "text_question", label: "No key" };
      await render({ transport: fake.transport, journey: "journey-1" }, (one) => [
        ask(one, "heading", heading),
        ask(one, "row", row),
        ask(one, "keyless", keyless),
      ]);
      await answer(fake, screenOf("patron_details", [heading, row, keyless]));
      for (const name of ["heading", "row", "keyless"]) {
        await type(name, typedPin);
        expect(shows(name, undefined), name).toBe(true);
      }
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    it("refuses a handle useJourney did not answer, a copy included, and names no value", async () => {
      await onDetails();
      for (const stranger of [{ ...handle() }, pin, typedPin, null]) {
        let thrown: unknown;
        const Stray = (): ReactNode => {
          useQuestion(stranger as unknown as JourneyHandle, asElement(pin));
          return null;
        };
        const stray = createRoot(doc.createElement("div") as Parameters<typeof createRoot>[0]);
        try {
          await act(async () => stray.render(createElement(Stray)));
        } catch (reason) {
          thrown = reason;
        }
        expect(thrown instanceof TypeError).toBe(true);
        expect((thrown as Error).message === "the handle was not answered by useJourney").toBe(
          true,
        );
      }
      // React before 19 logs what a render threw, whoever catches it.
      if (/^18\./.test(React.version)) {
        const logged = consoles.flatMap((spy) => spy.mock.calls.flat().map(String));
        expect(logged.some((text) => text.includes(typedPin))).toBe(false);
        for (const spy of consoles) spy.mockClear();
      }
    });
  });

  describe("a registered component that sets its own value", () => {
    const effects = [
      ["a passive effect", useEffect],
      ["a layout effect", useLayoutEffect],
    ] as const;
    /** Sets `value` in `effect`, as it mounts or after every render. */
    function setting(effect: typeof useEffect, value: string, when: "mount" | "render") {
      let count = 0;
      const Setting = (props: ElementProps): ReactNode => {
        const { setValue } = props;
        count += 1;
        shown.set("own", { value: props.value, setValue });
        const set = () => {
          // Far past where it settles, so a loop ends in a count, not a crash.
          if (count < 40) setValue(value);
        };
        effect(set, when === "mount" ? [] : undefined);
        return null;
      };
      const components = { secret_question: Setting, text_question: Setting };
      return {
        components: components as NonNullable<UseJourneyOptions["components"]>,
        count: () => count,
      };
    }
    const drawList: Lay = (one) =>
      one.answer?.__typename === "JourneyScreen"
        ? createElement(ElementList, { handle: one, elements: one.answer.elements })
        : null;

    // Sabotage: taking an equal value for a new one turns this red.
    it.each(
      effects.flatMap(([name, effect]) =>
        [pin, firstName].map((element) => [name, element.type, effect, element] as const),
      ),
    )("after every render, in %s of a %s, settles", async (_name, _type, effect, element) => {
      const own = setting(effect, secondPin, "render");
      const fake = heldTransport();
      const options = { transport: fake.transport, journey: "journey-1" };
      await render({ ...options, components: own.components }, drawList);
      await answer(fake, screenOf("patron_details", [element]));
      expect(shows("own", secondPin)).toBe(true);
      expect(own.count()).toBeLessThan(5);
    });

    // Sabotage: a submit that clears every visit's secrets, and not its own
    // alone, turns this red.
    it.each(effects)(
      "as it mounts, in %s, is sent, on a screen a submit reached too",
      async (_name, effect) => {
        const own = setting(effect, secondPin, "mount");
        const fake = heldTransport();
        const options = { transport: fake.transport, journey: "journey-1" };
        await render({ ...options, components: own.components }, drawList);
        await answer(fake, screenOf("patron_details", [pin]));
        expect(shows("own", secondPin)).toBe(true);
        await submit();
        await answer(fake, payload(screenOf("card_choice", [pin])));
        expect(at(handle())).toBe("journey-1/card_choice");
        expect(shows("own", secondPin)).toBe(true);
        await submit();
        expect(fake.sentKeys()).toEqual([["library_pin"], ["library_pin"]]);
        await answer(fake, payload(null, [finding]));
        expect(shows("own", undefined)).toBe(true);
      },
    );
  });

  describe("after a submit", () => {
    // Sabotage: a submit that clears nothing turns each of these red, and so
    // does a store that keeps the value too and sends it where the hook holds
    // none.
    it.each([
      ["refused with findings", payload(null, [finding])],
      ["taken, and answered with the same screen", payload(details)],
    ])("the secret is cleared when it is %s", async (_name, answered) => {
      const { fake } = await onDetails();
      await submit();
      expect(shows("pin", typedPin)).toBe(true);
      await answer(fake, answered);
      expect(handle().status).toBe("screen");
      expect(shows("pin", undefined)).toBe(true);
      await submit();
      expect(fake.responses().map((sent) => "library_pin" in sent)).toEqual([true, false]);
    });

    // Sabotage: a submit that clears every visit's secrets, and not its own
    // alone, turns this red.
    it("a late answer to one Journey's submit leaves the secret typed in the next", async () => {
      const { fake, options } = await onDetails();
      await submit();
      const late = fake.last();
      await render({ ...options, journey: "journey-2" });
      await answer(fake, details);
      await type("pin", secondPin);
      await run(() => late.resolve(payload(null, [finding])));
      expect(at(handle())).toBe("journey-2/patron_details");
      expect(shows("pin", secondPin)).toBe(true);
      await submit();
      expect(fake.responses()[1]?.library_pin === secondPin).toBe(true);
    });

    it("the secret is cleared when it fails in transit", async () => {
      const { fake } = await onDetails();
      await submit();
      await run(() => fake.last().reject(new JourneyError("transport", "no answer")));
      expect(handle().status).toBe("screen");
      expect(shows("pin", undefined)).toBe(true);
    });

    it("the secret is kept when the transport was never called", async () => {
      const fake = heldTransport();
      await render({ transport: fake.transport, journey: "journey-1" });
      await answer(fake, screenOf("patron_details", [pin, { type: "branch_picker", key: "b" }]));
      expect(handle().blocked).toBe(true);
      await type("pin", typedPin);
      await submit();
      expect(fake.sentKeys()).toEqual([]);
      expect(shows("pin", typedPin)).toBe(true);
    });

    // Sabotage: dropping the check that nothing was pending turns this red: the
    // submit the core ignores clears what the visitor typed.
    it("the secret is kept by a submit made while a move is pending", async () => {
      const { fake } = await onDetails();
      await run(() => handle().back());
      await submit();
      expect(fake.sentKeys()).toEqual([]);
      expect(shows("pin", typedPin)).toBe(true);
      await run(() => fake.last().reject(new JourneyError("transport", "no answer")));
      expect(handle().status).toBe("screen");
      await submit();
      expect(fake.responses()[0]?.library_pin === typedPin).toBe(true);
    });

    // Sabotage: unregistering the hook as an Activity hides it turns these
    // red: the submit leaves the secret out, or the clear does not reach it.
    it.skipIf(!Activity)("the secret is cleared while an Activity hides its question", async () => {
      const lay =
        (hidden: boolean): Lay =>
        (one) =>
          createElement(
            Activity as NonNullable<typeof Activity>,
            { mode: hidden ? "hidden" : "visible" },
            ask(one),
          );
      const { fake, options } = await onDetails({}, lay(false));
      await submit();
      await render(options, lay(true));
      await answer(fake, payload(null, [finding]));
      await render(options, lay(false));
      expect(shows("pin", undefined)).toBe(true);
    });

    it.each(hiders)(
      "the secret is sent and cleared where %s hides its question",
      async (_name, hide) => {
        const lay =
          (hidden: boolean): Lay =>
          (one) =>
            hide(hidden, ask(one));
        const { fake, options } = await onDetails({}, lay(false));
        await render(options, lay(true));
        await submit();
        expect(fake.responses()[0]?.library_pin === typedPin).toBe(true);
        await answer(fake, payload(null, [finding]));
        await render(options, lay(false));
        expect(shows("pin", undefined)).toBe(true);
      },
    );
  });

  describe("a question that stays mounted", () => {
    // Sabotage: leaving the place out of what the hook holds its value by
    // turns this red, and so does clearing it in an effect.
    it("answers nothing typed on the last screen to any render of the next, the same key included", async () => {
      const { fake } = await onDetails();
      await run(() => handle().back());
      await answer(fake, payload(card));
      expect(at(handle())).toBe("journey-1/card_choice");
      neverShownAt("journey-1/card_choice");
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
      await run(() => shown.get("pin")?.setValue(secondPin));
      expect(shows("pin", secondPin)).toBe(true);
    });

    // Sabotage: leaving the place out of what the hook holds its value by
    // turns this red.
    it("starts a text question of the next screen from what the server presented", async () => {
      const { fake } = await onDetails();
      await type("name", "Ada");
      await run(() => handle().back());
      await answer(fake, payload(card));
      expect(shown.get("name")?.value).not.toBe("Ada");
    });

    // Sabotage: reading a hook without asking where it was drawn turns this red.
    it("sends nothing typed on the last screen before React has drawn the next", async () => {
      const { fake } = await onDetails();
      const { machine } = internalsOf(handle()) ?? {};
      const drawnThen = handle();
      const setThen = shown.get("pin")?.setValue;
      let sent = false;
      machine?.subscribe(() => {
        const { answer: now } = machine.getSnapshot();
        if (sent || now?.__typename !== "JourneyScreen" || now.screen.key !== "card_choice") return;
        sent = true;
        setThen?.(secondPin);
        drawnThen.setResponse("library_pin", secondPin);
        drawnThen.submit("details_submitted");
      });
      await run(() => drawnThen.back());
      await answer(fake, payload(card));
      expect(sent).toBe(true);
      expect(fake.responses().map((one) => holdsPin(one))).toEqual([false]);
      expect(fake.of("submit")[0]?.request.screen).toBe("card_choice");
    });

    it("takes nothing from a setter kept from the last screen", async () => {
      const { fake } = await onDetails();
      const kept = shown.get("pin")?.setValue;
      await run(() => handle().back());
      await answer(fake, payload(card));
      await run(() => kept?.(secondPin));
      expect(shows("pin", undefined)).toBe(true);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    // Sabotage: keeping the secret in the store by its key, and reading it back
    // from there, turns this red. The second host never renders the question
    // between the two screens.
    it("answers nothing typed in one Journey to another on the same screen key", async () => {
      for (const lay of [both, keeping()]) {
        const { fake, options } = await onDetails({}, lay);
        renders = [];
        await render({ ...options, journey: "journey-2" }, lay);
        await answer(fake, details);
        expect(at(handle())).toBe("journey-2/patron_details");
        neverShownAt("journey-2/patron_details");
        expect(shows("pin", undefined)).toBe(true);
        await submit();
        expect(fake.sentKeys()).toEqual([[]]);
        await act(async () => root.render(null));
      }
    });

    // Sabotage: a setter that tells the store nothing where its hook is at
    // another visit turns this red: the next Journey is sent the response.
    it("drops the last screen's other responses as a setter kept from it is called", async () => {
      const lay: Lay = (one) => ask(one);
      const { fake, options } = await onDetails({}, lay);
      const kept = shown.get("pin")?.setValue;
      await run(() => handle().setResponse("first_name", "Ada"));
      await render({ ...options, journey: "journey-2" }, lay);
      await run(() => kept?.(secondPin));
      await answer(fake, details);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    // Sabotage: leaving the Journey out of the place turns this red.
    it("answers what the next Journey presented on the same screen key", async () => {
      const presenting = (value: string) =>
        screenOf("patron_details", [{ ...firstName, value }, pin]);
      let kept: JourneyHandle | null = null;
      const lay: Lay = (one) => {
        if (kept === null || one.status === "screen") kept = one;
        const { answer: drawn } = kept;
        const element = drawn?.__typename === "JourneyScreen" ? drawn.elements[0] : firstName;
        return ask(kept, "name", element as object);
      };
      const fake = heldTransport();
      const options = { transport: fake.transport, journey: "journey-1" };
      await render(options, lay);
      await answer(fake, presenting("Ada"));
      expect(shows("name", "Ada")).toBe(true);
      await render({ ...options, journey: "journey-2" }, lay);
      await answer(fake, presenting("Grace"));
      expect(shows("name", "Grace")).toBe(true);
    });

    // Sabotage: a machine that drops what the store left it to do turns this
    // red: nothing else has React draw the question again.
    it("is emptied as the Journey moves on, where React draws it for nothing else", async () => {
      const Alone = memo(Ask);
      const { fake } = await onDetails(
        {},
        pinning((one) => createElement(Alone, { name: "pin", handle: one, element: pin })),
      );
      await run(() => handle().back());
      await answer(fake, payload(card));
      expect(shows("pin", undefined)).toBe(true);
    });

    // Sabotage: a text response shown only where the machine is turns this red.
    it("shows what a text question's setter sets, on a handle the host kept", async () => {
      const { fake } = await onDetails({}, pinning(both));
      await run(() => handle().back());
      await answer(fake, payload(card));
      await type("name", "Ada");
      expect(shows("name", "Ada")).toBe(true);
    });

    // Sabotage: a setter of its own for each visit turns this red.
    it("keeps a text question's setter from screen to screen", async () => {
      const { fake } = await onDetails();
      const setter = shown.get("name")?.setValue;
      await run(() => handle().back());
      await answer(fake, payload(card));
      expect(at(handle())).toBe("journey-1/card_choice");
      expect(shown.get("name")?.setValue).toBe(setter);
    });

    // Sabotage: leaving the store out of what the hook holds its value by
    // turns this red: the question keeps showing what the new store does not hold.
    it("shows a text question what the server presents after a rebuild, where the host kept the last screen's handle", async () => {
      const presenting = (value: string) =>
        screenOf("patron_details", [{ ...firstName, value }, pin]);
      let kept: JourneyHandle | null = null;
      const lay: Lay = (one) => {
        if (kept === null || one.status === "screen") kept = one;
        const { answer: drawn } = kept;
        const element = drawn?.__typename === "JourneyScreen" ? drawn.elements[0] : firstName;
        return ask(kept, "name", element as object);
      };
      const fake = heldTransport();
      const options = { transport: fake.transport, journey: "journey-1" };
      await render(options, lay);
      await answer(fake, presenting("Ada"));
      await type("name", "Rosa");
      await render({ ...options, polling: { floorMs: 2000 } }, lay);
      await answer(fake, presenting("Grace"));
      expect(shows("name", "Grace")).toBe(true);
      await submit();
      expect(fake.responses()).toEqual([{ first_name: "Grace" }]);
    });

    // Sabotage: leaving the last store its secrets turns this red.
    it("empties a question drawn from a handle kept past a rebuild, and starts afresh after it", async () => {
      const lay = keeping();
      const { fake, options } = await onDetails({}, lay);
      const before = handle();
      await render({ ...options, polling: { floorMs: 2000 } }, lay);
      expect(handle().status).toBe("loading");
      expect(shows("pin", undefined)).toBe(true);
      const read = fake.last();
      await run(() => before.submit("details_submitted"));
      expect(fake.sentKeys()).toEqual([[]]);
      await type("pin", secondPin);
      renders = [];
      await run(() => read.resolve(details));
      expect(handle().status).toBe("screen");
      neverShownAt("journey-1/patron_details");
      await submit();
      expect(fake.sentKeys()).toEqual([[], []]);
    });

    it.each([
      ["a polling number", { polling: { floorMs: 2000 } }],
      ["the sets", { sets: ["library.kinds/1"] }],
      ["the draft setting", { drafts: true }],
    ])("answers and sends nothing typed before %s rebuilt the Journey", async (_name, changed) => {
      const { fake, options } = await onDetails();
      const before = handle();
      const kept = shown.get("pin")?.setValue;
      renders = [];
      await render({ ...options, ...changed });
      expect(internalsOf(handle())?.machine).not.toBe(internalsOf(before)?.machine);
      await answer(fake, details);
      expect(at(handle())).toBe("journey-1/patron_details");
      expect(renders.length).toBeGreaterThan(0);
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await run(() => kept?.(secondPin));
      expect(shows("pin", undefined)).toBe(true);
      await submit();
      await run(() => before.submit("details_submitted"));
      expect(fake.responses().map((one) => holdsPin(one))).toEqual([false, false]);
    });

    const rebuilt = { polling: { floorMs: 2000 } };

    // Sabotage: emptying the last store in a passive effect turns this red: the
    // layout effect comes first. So does emptying it without counting that as a
    // departure, as the render that effect asks for is answered the old value.
    it("drawn from a handle kept past a rebuild is neither sent nor answered from the commit on", async () => {
      const lay: Lay = (one) => {
        const [again, setAgain] = useState(false);
        const kept = useRef(one);
        if (kept.current.answer === null) kept.current = one;
        const { machine } = internalsOf(one) ?? {};
        const first = useRef(machine);
        useLayoutEffect(() => {
          if (machine === first.current) return;
          first.current = machine;
          kept.current.submit("details_submitted");
          renders = [];
          setAgain(true);
        }, [machine]);
        return [ask(kept.current), again ? createElement("p", { key: "again" }) : null];
      };
      const { fake, options } = await onDetails({}, lay);
      await render({ ...options, ...rebuilt }, lay);
      expect(fake.sentKeys()).toEqual([[]]);
      expect(renders.length).toBeGreaterThan(0);
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      expect(shows("pin", undefined)).toBe(true);
    });

    it("drawn from a handle kept past a rebuild holds what is typed after it, for that handle alone", async () => {
      const lay = pinning(ask);
      const { fake, options } = await onDetails({}, lay);
      const before = handle();
      await render({ ...options, ...rebuilt }, lay);
      await answer(fake, details);
      await type("pin", secondPin);
      expect(shows("pin", secondPin)).toBe(true);
      await submit();
      await run(() => before.submit("details_submitted"));
      expect(fake.responses().map((one) => holdsPin(one))).toEqual([false, true]);
    });

    // Sabotage: never moving on the store the next rebuild ends turns this red:
    // the second rebuild empties the first handle's question again, and leaves
    // the second handle's its secret.
    it("drawn from a handle kept past two rebuilds is emptied by the first alone", async () => {
      const kept: JourneyHandle[] = [];
      const lay: Lay = (one) => {
        const known = kept.some((each) => internalsOf(each)?.machine === internalsOf(one)?.machine);
        if (!known && one.answer !== null) kept.push(one);
        return kept.map((each, index) => ask(each, index === 0 ? "pin" : "later"));
      };
      const { fake, options } = await onDetails({}, lay);
      await render({ ...options, ...rebuilt }, lay);
      expect(shows("pin", undefined)).toBe(true);
      await answer(fake, details);
      await type("pin", secondPin);
      await type("later", typedPin);
      expect([shows("pin", secondPin), shows("later", typedPin)]).toEqual([true, true]);
      await render({ ...options, polling: { floorMs: 3000 } }, lay);
      expect([shows("pin", secondPin), shows("later", undefined)]).toEqual([true, true]);
      await run(() => kept[0]?.submit("details_submitted"));
      await run(() => kept[1]?.submit("details_submitted"));
      expect(fake.responses().map((one) => one.library_pin === secondPin)).toEqual([true, false]);
      expect(fake.sentKeys()).toEqual([["library_pin"], []]);
    });

    // Sabotage: having React draw the question empty, and not with what it holds
    // by then, turns this red.
    it("drawn from a handle kept past a rebuild keeps what is typed before React draws it empty", async () => {
      const pinned = pinning(ask);
      const lay: Lay = (one) => {
        const { machine } = internalsOf(one) ?? {};
        const last = useRef(machine);
        useLayoutEffect(() => {
          if (machine === last.current) return;
          last.current = machine;
          renders = [];
          shown.get("pin")?.setValue(secondPin);
        }, [machine]);
        return pinned(one);
      };
      const { fake, options } = await onDetails({}, lay);
      const before = handle();
      await render({ ...options, ...rebuilt }, lay);
      expect(shows("pin", secondPin)).toBe(true);
      expect(renders.length).toBeGreaterThan(0);
      expect(renders.some((one) => one.value === typedPin)).toBe(false);
      await run(() => before.submit("details_submitted"));
      expect(fake.responses().map((one) => one.library_pin === secondPin)).toEqual([true]);
    });

    // Sabotage: emptying the last store in a passive effect turns this red, as
    // a hidden Activity runs none; and so does leaving React to draw it empty
    // to a passive effect alone.
    it.skipIf(!Activity)(
      "drawn from a handle kept past a rebuild is emptied where an Activity hides the component that holds the Journey",
      async () => {
        const fake = heldTransport();
        const options = { transport: fake.transport, journey: "journey-1" };
        let kept: JourneyHandle | null = null;
        const keep: Lay = (one) => {
          if (one.answer !== null) kept ??= one;
          return null;
        };
        const draw = (hidden: boolean, more: Partial<UseJourneyOptions> = {}) =>
          act(async () => {
            root.render([
              createElement(
                Activity as NonNullable<typeof Activity>,
                { key: "journey", mode: hidden ? "hidden" : "visible" },
                createElement(Host, { options: { ...options, ...more }, lay: keep }),
              ),
              kept === null ? null : ask(kept),
            ]);
            await settled();
          });
        await draw(false);
        await answer(fake, details);
        await draw(false);
        await type("pin", typedPin);
        expect(shows("pin", typedPin)).toBe(true);
        await draw(true);
        await draw(true, rebuilt);
        expect(shows("pin", undefined)).toBe(true);
        await run(() => kept?.submit("details_submitted"));
        expect(fake.sentKeys()).toEqual([[]]);
      },
    );

    // Sabotage: telling the store only of another answer turns this red: the
    // findings leave the answer as it was.
    it("drawn from a handle the host kept is emptied by findings that name another Journey", async () => {
      const { fake } = await onDetails({}, pinning(ask));
      await run(() => handle().back());
      await answer(fake, payload(null, [finding], "journey-2"));
      expect(at(handle())).toBe("journey-2/patron_details");
      expect(shows("pin", undefined)).toBe(true);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    it("starts afresh when the host hands it another question", async () => {
      const cardPin = { ...pin, key: "card_pin" };
      const lay =
        (element: object): Lay =>
        (one) =>
          ask(one, "pin", element);
      const fake = heldTransport();
      const options = { transport: fake.transport, journey: "journey-1" };
      await render(options, lay(pin));
      await answer(fake, screenOf("patron_details", [pin, cardPin]));
      await type("pin", typedPin);
      renders = [];
      await render(options, lay(cardPin));
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    // Sabotage: a store that keeps what is typed into a secret question, as it
    // keeps any other response, turns this red.
    it("answers nothing typed as a secret once a draft presents the key as another type", async () => {
      const { fake } = await onDetails({ drafts: true }, (one) => {
        const { answer: drawn } = one;
        const element =
          drawn?.__typename === "JourneyScreen"
            ? drawn.elements.find((each) => (each as { key?: string }).key === "library_pin")
            : undefined;
        return [ask(one, "pin", element ?? pin), ask(one, "name", firstName)];
      });
      await type("name", "Ada");
      renders = [];
      const open = { type: "text_question", key: "library_pin", label: "PIN" };
      await answer(fake, screenOf("patron_details", [firstName, open]));
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await type("name", "Grace");
      await submit();
      expect(fake.calls.some((call) => holdsPin(call.request))).toBe(false);
    });

    // Sabotage: typing that does not ask whether the drawn question is still a
    // secret one turns this red: the next draft's answer finds the value held.
    it("takes nothing typed while a draft presents the key as another type, before React draws it", async () => {
      const { fake } = await onDetails({ drafts: true });
      const open = { type: "text_question", key: "library_pin", label: "PIN" };
      await act(async () => {
        for (const element of [open, pin]) {
          handle().setResponse("first_name", `Ada ${fake.of("draft").length}`);
          await settled();
          fake.last().resolve(screenOf("patron_details", [firstName, element]));
          await settled();
          if (element === open) {
            renders = [];
            shown.get("pin")?.setValue(secondPin);
          }
        }
      });
      expect(fake.of("draft").length).toBe(2);
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await submit();
      expect(fake.sentKeys()).toEqual([["first_name"]]);
    });

    it("keeps what was typed through a draft's answer and the host's own renders", async () => {
      const { fake, options } = await onDetails({ drafts: true });
      await type("name", "Ada");
      await answer(fake, screenOf("patron_details", [heading, pin, firstName]));
      await render({ ...options });
      expect(shows("pin", typedPin)).toBe(true);
      await submit();
      expect(fake.responses()[0]?.library_pin === typedPin).toBe(true);
    });

    it("holds one value under React's development double mount, and sends it once", async () => {
      const fake = heldTransport();
      await render({ transport: fake.transport, journey: "journey-1" }, both, true);
      await answer(fake, details);
      await type("pin", typedPin);
      expect(shows("pin", typedPin)).toBe(true);
      await submit();
      expect(fake.sentKeys()).toHaveLength(1);
      expect(fake.responses()[0]?.library_pin === typedPin).toBe(true);
      await answer(fake, payload(null, [finding]));
      expect(shows("pin", undefined)).toBe(true);
    });
  });

  describe("a question that unmounts", () => {
    // Sabotage: a store that forgets no unmounted hook turns this red.
    it("takes nothing the host sets for it after", async () => {
      const { fake, options } = await onDetails();
      await render(options, (one) => ask(one, "name", firstName));
      await run(() => handle().setResponse("library_pin", secondPin));
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    it("drops its secret, which a later mount of the same question does not find", async () => {
      const { fake, options } = await onDetails();
      const kept = shown.get("pin")?.setValue;
      await render(options, (one) => ask(one, "name", firstName));
      await submit();
      await answer(fake, payload(null, [finding]));
      renders = [];
      await render(options);
      await run(() => kept?.(secondPin));
      expect(shows("pin", undefined)).toBe(true);
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await submit();
      expect(fake.sentKeys()).toEqual([[], []]);
    });

    it("hands nothing to the mount that takes its place in the same commit", async () => {
      const { fake, options } = await onDetails();
      renders = [];
      await render(options, (one) =>
        createElement(Ask, { key: "replaced", name: "pin", handle: one, element: pin }),
      );
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    // Sabotage: registering the hook in a passive effect turns this red: the
    // unmounted hook is still read in the commit that unmounted it.
    it("is read by no submit, from the commit that unmounts it on", async () => {
      const { fake, options } = await onDetails();
      function Eager(props: { handle: JourneyHandle }): ReactNode {
        const { submit: send } = props.handle;
        const sent = useRef(false);
        useLayoutEffect(() => {
          if (!sent.current) send("details_submitted");
          sent.current = true;
        }, [send]);
        return null;
      }
      await render(options, (one) => createElement(Eager, { handle: one }));
      expect(fake.sentKeys()).toEqual([[]]);
    });
  });

  describe.each(drawers)("a question %s, hidden", (_drawer, draw, components) => {
    // Sabotage: registering the hook only as it is mounted turns this red on
    // a React where development's double effect unregisters it.
    it("by nothing, but mounted under StrictMode, is sent and cleared", async () => {
      const fake = heldTransport();
      const options = { transport: fake.transport, journey: "journey-1", ...components() };
      await render(options, draw, true);
      await answer(fake, details);
      await type("pin", typedPin);
      await submit();
      expect(fake.responses()[0]?.library_pin === typedPin).toBe(true);
      await answer(fake, payload(null, [finding]));
      expect(shows("pin", undefined)).toBe(true);
    });

    /** The PIN typed, then its question hidden. */
    async function hiddenBy(hide: Hide) {
      const lay =
        (hidden: boolean): Lay =>
        (one) =>
          hide(hidden, draw(one));
      const { fake, options } = await onDetails(components(), lay(false));
      const kept = shown.get("pin")?.setValue;
      await render(options, lay(true));
      return { fake, options, lay, kept };
    }

    // Sabotage: leaving the unregistration to the insertion effect's cleanup
    // turns this red on a React before 19.2, which runs none for a question
    // unmounted while a Suspense hides it.
    it.each(hiders)("by %s is read by no submit once it is unmounted", async (_name, hide) => {
      const { fake, options, kept } = await hiddenBy(hide);
      await render(options, () => null);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
      await answer(fake, payload(null, [finding]));
      await run(() => kept?.(secondPin));
      await submit();
      expect(fake.sentKeys()).toEqual([[], []]);
    });

    it.each(hiders)("by %s leaves nothing to a later mount", async (_name, hide) => {
      const { fake, options, lay, kept } = await hiddenBy(hide);
      await render(options, () => null);
      renders = [];
      await render(options, lay(false));
      await run(() => kept?.(secondPin));
      expect(shows("pin", undefined)).toBe(true);
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });

    type Hidden = Awaited<ReturnType<typeof hiddenBy>>;
    /** Each way the machine leaves the screen and comes back to it, the question hidden throughout. */
    const journeys: [string, (hidden: Hidden) => Promise<UseJourneyOptions>][] = [
      [
        "another screen",
        async ({ fake, options }) => {
          await run(() => handle().back());
          await answer(fake, payload(card));
          await run(() => handle().back());
          await answer(fake, payload(details));
          return options;
        },
      ],
      [
        "another Journey",
        async ({ fake, options, lay }) => {
          await render({ ...options, journey: "journey-2" }, lay(true));
          await answer(fake, details);
          await render(options, lay(true));
          await answer(fake, details);
          return options;
        },
      ],
      [
        "a rebuild",
        async ({ fake, options, lay }) => {
          const next = { ...options, polling: { floorMs: 2000 } };
          await render(next, lay(true));
          await answer(fake, details);
          return next;
        },
      ],
    ];
    const paths = hiders.flatMap(([by, hide]) =>
      journeys.map(([past, go]) => [by, past, hide, go] as const),
    );

    // Sabotage: dropping what a question holds only when its hook next renders
    // turns this red: a hidden one renders nothing on the screen between.
    it.each(paths)("by %s through %s and back, sends nothing", async (_by, _past, hide, go) => {
      const hidden = await hiddenBy(hide);
      await go(hidden);
      expect(at(handle())).toBe("journey-1/patron_details");
      await submit();
      expect(hidden.fake.sentKeys()).toEqual([[]]);
    });

    it.each(paths)("by %s through %s and back, shows nothing", async (_by, _past, hide, go) => {
      const hidden = await hiddenBy(hide);
      const options = await go(hidden);
      renders = [];
      await render(options, hidden.lay(false));
      expect(shows("pin", undefined)).toBe(true);
      expect(renders.length).toBeGreaterThan(0);
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      await submit();
      expect(hidden.fake.sentKeys()).toEqual([[]]);
    });

    // Sabotage: a store that is not told when the machine leaves a screen
    // turns this red: what was typed stays until the host draws the next one.
    it("by nothing, but drawn from a handle the host kept, is emptied as the Journey moves on", async () => {
      const { fake } = await onDetails(components(), pinning(draw));
      expect(shows("pin", typedPin)).toBe(true);
      await run(() => handle().back());
      await answer(fake, payload(card));
      expect(shows("pin", undefined)).toBe(true);
      // Sabotage: a `setResponse` that asks a secret's hook for no place turns
      // this red.
      await run(() => handle().setResponse("library_pin", secondPin));
      expect(shows("pin", undefined)).toBe(true);
    });

    const open = { ...firstName, key: "library_pin", label: "PIN" };
    /** What a draft's answer may put in the PIN's place, the screen staying the same. */
    const gone: [string, object[]][] = [
      ["takes it off the screen", [firstName]],
      ["makes it a text question", [firstName, open]],
    ];
    /** A draft asked for by a text response, and answered with `elements`. */
    async function drafted(fake: ReturnType<typeof heldTransport>, elements: object[]) {
      const next = screenOf("patron_details", elements);
      handle().setResponse("first_name", `Ada ${fake.of("draft").length}`);
      await settled();
      fake.last().resolve(next);
      await settled();
      expect(
        handle().answer === next || internalsOf(handle())?.machine.getSnapshot().answer === next,
      ).toBe(true);
    }
    /** Holds that the PIN typed before is gone: `shown` is only the last render of it. */
    async function forgotten(fake: ReturnType<typeof heldTransport>) {
      expect(renders.some((one) => holdsPin(one.value))).toBe(false);
      expect(shows("pin", undefined)).toBe(true);
      await submit();
      expect(fake.responses().some((sent) => holdsPin(sent))).toBe(false);
    }

    // Sabotage: a store that clears a secret only as the machine leaves its
    // screen turns these red.
    describe.each(gone)("where a draft's answer %s and the next puts it back", (_what, without) => {
      it.each([
        ["drawn in between", false],
        ["in one step", true],
      ])("by nothing, %s, is empty and sends nothing", async (_name, once) => {
        const { fake } = await onDetails({ ...components(), drafts: true }, draw);
        renders = [];
        if (once) {
          await act(async () => {
            await drafted(fake, without);
            renders = [];
            await drafted(fake, [firstName, pin]);
          });
        } else {
          await act(() => drafted(fake, without));
          await submit();
          expect(fake.responses().some((sent) => holdsPin(sent))).toBe(false);
          await run(() => fake.last().resolve(payload(null, [finding])));
          await act(() => drafted(fake, [firstName, pin]));
        }
        await forgotten(fake);
      });

      it.each(
        hiders.flatMap(([by, hide]) =>
          [false, true].map(
            (reveal) => [by, reveal ? "revealed" : "hidden", hide, reveal] as const,
          ),
        ),
      )("by %s, %s in between, is empty and sends nothing", async (_by, _name, hide, reveal) => {
        const lay =
          (hidden: boolean): Lay =>
          (one) =>
            hide(hidden, draw(one));
        const { fake, options } = await onDetails({ ...components(), drafts: true }, lay(false));
        await render(options, lay(true));
        await act(() => drafted(fake, without));
        if (reveal) {
          await render(options, lay(false));
          await render(options, lay(true));
        }
        renders = [];
        await act(() => drafted(fake, [firstName, pin]));
        await render(options, lay(false));
        await forgotten(fake);
      });
    });

    // Sabotage: an answer's clear that looks for the question at the top level
    // alone turns these red.
    it.each(["row", "group"])(
      "by nothing, in a %s, keeps its value through a draft's answer that keeps it",
      async (type) => {
        const nested = () => [firstName, { type, key: "pin_box", elements: [pin] }];
        const { fake } = await onDetails({ ...components(), drafts: true }, draw);
        await act(() => drafted(fake, nested()));
        await run(() => shown.get("pin")?.setValue(typedPin));
        await act(() => drafted(fake, nested()));
        expect(shows("pin", typedPin)).toBe(true);
        await submit();
        expect(fake.responses().map((sent) => sent.library_pin === typedPin)).toEqual([true]);
      },
    );

    it("by nothing, keeps its value through a draft's answer that keeps it, and through one that comes too late", async () => {
      const { fake, options } = await onDetails({ ...components(), drafts: true }, draw);
      await act(() => drafted(fake, [firstName, pin]));
      expect(shows("pin", typedPin)).toBe(true);
      await run(() => handle().setResponse("first_name", "Grace"));
      const late = fake.last();
      expect(late.operation).toBe("draft");
      await submit();
      await answer(fake, payload(null, [finding]));
      await type("pin", typedPin);
      await run(() => late.resolve(screenOf("patron_details", [firstName])));
      await render(options, draw);
      expect(shows("pin", typedPin)).toBe(true);
      await submit();
      expect(fake.responses()[1]?.library_pin === typedPin).toBe(true);
    });

    // Sabotage: a clear React has not come to yet, seen by a render, turns
    // this red where React draws the machine's own change first.
    it("by nothing, is answered to no render after the answer that takes it off, outside a test's batching", async () => {
      const { fake } = await onDetails({ ...components(), drafts: true }, draw);
      const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
      environment.IS_REACT_ACT_ENVIRONMENT = false;
      try {
        handle().setResponse("first_name", "Ada");
        await settled();
        renders = [];
        await drafted(fake, [firstName]);
        await drafted(fake, [firstName, pin]);
        await new Promise((done) => setTimeout(done, 20));
        expect(renders.some((one) => holdsPin(one.value))).toBe(false);
        expect(shows("pin", undefined)).toBe(true);
      } finally {
        environment.IS_REACT_ACT_ENVIRONMENT = true;
      }
    });

    /** Each way the machine leaves a screen: what it is called, what the host asks for, what is answered. */
    const departures: [string, string, (fake: ReturnType<typeof heldTransport>) => void][] = [
      ["a submit", "submit", (fake) => fake.last().resolve(payload(card))],
      ["a Back", "back", (fake) => fake.last().resolve(payload(card))],
      ["a refusal", "submit", (fake) => fake.last().reject(new JourneyError("refused", "no"))],
      ["a resume", "resume", () => {}],
    ];
    const keepers: [string, (drawn: Lay) => Lay][] = [
      ["kept for good", pinning],
      ["deferred", (drawn) => (one) => drawn(useDeferredValue(one))],
    ];

    // Sabotage: counting only the answers that take the question off a screen
    // that stays, and not those that leave it, turns these red on React 18,
    // which draws the machine's own change before the clear.
    it.each(
      departures.flatMap(([by, how, leave]) =>
        keepers.map(([kept, keep]) => [kept, by, how, leave, keep] as const),
      ),
    )(
      "by nothing, drawn from a handle %s, is answered to no render once %s leaves the screen, outside a test's batching",
      async (kept, _by, how, leave, keep) => {
        const lay = keep(draw);
        const { fake, options } = await onDetails(components(), lay);
        const { machine } = internalsOf(handle()) ?? {};
        if (machine === undefined) throw new Error("the handle holds no machine");
        const pause = () => new Promise((done) => setTimeout(done, 20));
        const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
        environment.IS_REACT_ACT_ENVIRONMENT = false;
        try {
          if (how === "submit") handle().submit("details_submitted");
          if (how === "back") handle().back();
          await pause();
          let left = 0;
          // From the very step on, before React or anything else is told.
          whenAnswered(machine, () => {
            left += 1;
            renders = [];
            return [];
          });
          if (how === "resume") {
            root.render(
              createElement(Host, { options: { ...options, journey: "journey-2" }, lay }),
            );
          }
          leave(fake);
          await pause();
          expect(left).toBe(1);
          expect(renders.some((one) => holdsPin(one.value))).toBe(false);
          if (kept === "kept for good") expect(shows("pin", undefined)).toBe(true);
        } finally {
          environment.IS_REACT_ACT_ENVIRONMENT = true;
        }
      },
    );

    // Sabotage: a hook that starts afresh though it holds nothing turns this
    // red: it renders once more than the text question beside it.
    it("by nothing, drawn from a handle the host kept with nothing typed, renders no more than a text question does", async () => {
      const fake = heldTransport();
      await render({ transport: fake.transport, journey: "journey-1" }, pinning(both));
      await answer(fake, details);
      renders = [];
      await submit();
      await answer(fake, payload(card));
      const count = (name: string) => renders.filter((one) => one.name === name).length;
      expect(count("name")).toBeGreaterThan(0);
      expect(count("pin")).toBe(count("name"));
    });

    // Sabotage: telling two visits to one screen apart by nothing turns this
    // red: the setter of the first visit types into the second.
    it("by nothing, through another screen and back in one step, is answered and sends nothing", async () => {
      let pinned: JourneyHandle | null = null;
      // A host that draws this screen alone, its last handle kept meanwhile.
      const lay: Lay = (one) => {
        const { answer: drawn } = one;
        const here = drawn?.__typename === "JourneyScreen" && drawn.screen.key === "patron_details";
        if (here || pinned === null) pinned = one;
        return draw(pinned);
      };
      const { fake } = await onDetails(components(), lay);
      const returned = screenOf("patron_details");
      const first = shown.get("pin")?.setValue;
      await act(async () => {
        handle().back();
        fake.last().resolve(payload(card));
        await settled();
        handle().back();
        fake.last().resolve(payload(returned));
        await settled();
        first?.(secondPin);
      });
      expect(handle().answer).toBe(returned);
      const after = renders.filter((one) => one.answer === returned);
      expect(after.length).toBeGreaterThan(0);
      expect(after.some((one) => holdsPin(one.value))).toBe(false);
      await submit();
      expect(fake.sentKeys()).toEqual([[]]);
    });
  });

  // In the package's own `Journey`. Such a call reaches no question, but the
  // store hears of it, and drops what was typed on a screen no longer drawn.
  describe("a secret question's setValue called after its screen or component is gone", () => {
    const go = { type: "button", key: "go", label: "Go", outcome: "details_submitted" };
    const asked = screenOf("patron_details", [{ ...firstName, value: "" }, pin, go]);
    const bare = screenOf("card_choice", [heading, go]);
    const waiting = { __typename: "JourneyWaiting", reason: "card_printing", retryAfterMs: 1 };
    const Named = (props: ElementProps): ReactNode => {
      shown.set("name", props);
      return null;
    };
    /** Empties itself as it unmounts, as a host's component may. */
    const Tidy = (props: ElementProps): ReactNode => {
      const { setValue } = props;
      shown.set("pin", props);
      useEffect(() => () => setValue(undefined), [setValue]);
      return null;
    };
    const Plain = (props: ElementProps): ReactNode => {
      shown.set("pin", props);
      return null;
    };
    const press = (label: string) =>
      run(() => {
        const buttons = Array.from(container.querySelectorAll("button")) as {
          textContent: string;
          click(): void;
        }[];
        const button = buttons.find((each) => each.textContent === label);
        if (!button) throw new Error("the Journey drew no such button");
        button.click();
      });
    type Fake = ReturnType<typeof heldTransport>;
    type Draw = (journey: string) => Promise<void>;
    /** Each way from the screen to one with the same key; `gone` is called once the first is gone. */
    const paths: [string, (fake: Fake, draw: Draw, gone: () => Promise<void>) => Promise<void>][] =
      [
        [
          "another Journey's screen",
          async (fake, draw, gone) => {
            await draw("journey-2");
            await gone();
            await answer(fake, asked);
            expect(fake.last().request.journey).toBe("journey-2");
          },
        ],
        [
          "a waiting answer",
          async (fake, _draw, gone) => {
            await press("Go");
            await answer(fake, payload(waiting as unknown as JourneyAnswer));
            await gone();
            await act(() => vi.waitFor(() => expect(fake.of("read").length).toBe(2)));
            await answer(fake, asked);
          },
        ],
        [
          "a screen with no questions, and a Back",
          async (fake, _draw, gone) => {
            await press("Go");
            await answer(fake, payload(bare));
            await gone();
            await press("Back");
            await answer(fake, payload(asked));
          },
        ],
      ];

    // Sabotage: a call that returns before the store hears of it turns these
    // red: what was typed into the text question is shown and sent again.
    it.each(
      paths.flatMap(([by, go]) =>
        ["by its own cleanup", "late"].map((how) => [how, by, go] as const),
      ),
    )(
      "%s drops the screen's other responses, through %s, and records nothing",
      async (how, _by, go) => {
        const fake = heldTransport();
        const components = {
          text_question: Named,
          secret_question: how === "late" ? Plain : Tidy,
        } as NonNullable<UseJourneyOptions["components"]>;
        const polling = { floorMs: 1 };
        const draw: Draw = (journey) =>
          act(async () => {
            const { transport } = fake;
            root.render(createElement(Journey, { transport, journey, components, polling }));
            await settled();
          });
        await draw("journey-1");
        await answer(fake, asked);
        await type("name", "Ada");
        await type("pin", typedPin);
        expect([shows("name", "Ada"), shows("pin", typedPin)]).toEqual([true, true]);
        const kept = shown.get("pin")?.setValue;
        await go(fake, draw, async () => {
          if (how === "late") await run(() => kept?.(secondPin));
        });
        expect([shows("name", ""), shows("pin", undefined)]).toEqual([true, true]);
        await run(() => kept?.(secondPin));
        expect([shows("name", ""), shows("pin", undefined)]).toEqual([true, true]);
        await press("Go");
        const [sent = {}] = fake.responses().slice(-1);
        expect([Object.keys(sent), sent.first_name === ""]).toEqual([["first_name"], true]);
      },
    );
  });

  describe("another Journey's answer, its screen of the same key, in the package's own Journey", () => {
    const go = { type: "button", key: "go", label: "Go", outcome: "details_submitted" };
    const lastName = { type: "text_question", key: "last_name", label: "Last name" };
    const asking = (first: string, last: string) =>
      screenOf("patron_details", [
        { ...firstName, value: first },
        { ...lastName, value: last },
        go,
      ]);
    const Named = (props: ElementProps): ReactNode => {
      shown.set((props.element as { key: string }).key, props);
      return null;
    };
    const press = (label: string) =>
      run(() => {
        const buttons = Array.from(container.querySelectorAll("button")) as {
          textContent: string;
          click(): void;
        }[];
        buttons.find((each) => each.textContent === label)?.click();
      });
    const values = () => [shown.get("first_name")?.value, shown.get("last_name")?.value];
    type Fake = ReturnType<typeof heldTransport>;
    const answers: [string, (fake: Fake) => Promise<void>][] = [
      [
        "a submit's answer",
        async (fake) => {
          await press("Go");
          await answer(fake, payload(asking("Grace", "Ito"), [], "journey-2"));
        },
      ],
      [
        "a Back's answer",
        async (fake) => {
          await press("Back");
          await answer(fake, payload(asking("Grace", "Ito"), [], "journey-2"));
        },
      ],
      [
        "findings that leave up a screen answered before",
        async (fake) => {
          await press("Go");
          await answer(fake, payload(asking("Grace", "Ito")));
          await press("Go");
          await answer(
            fake,
            payload(null, [{ ...finding, elementKey: "first_name" }], "journey-2"),
          );
        },
      ],
    ];

    // Sabotage: leaving the place out of what the hook holds its value by turns
    // these red: the last value is shown, and the new one sent.
    it.each(answers)("%s, shows what a submit sends", async (_name, go) => {
      const fake = heldTransport();
      const components = { text_question: Named } as NonNullable<UseJourneyOptions["components"]>;
      await run(() => {
        const { transport } = fake;
        root.render(createElement(Journey, { transport, journey: "journey-1", components }));
      });
      await answer(fake, asking("Ada", "Diaz"));
      await type("last_name", "Rosa");
      expect(values()).toEqual(["Ada", "Rosa"]);
      await go(fake);
      expect(values()).toEqual(["Grace", "Rosa"]);
      await press("Go");
      const [sent = {}] = fake.responses().slice(-1);
      expect([sent.first_name, sent.last_name]).toEqual(values());
      expect(fake.last().request.journey).toBe("journey-2");
    });
  });

  describe("a key that is both a secret question's and another's, in the package's own Journey", () => {
    const open = { type: "text_question", key: "library_pin", label: "PIN", value: "none" };
    const go = { type: "button", key: "go", label: "Go", outcome: "details_submitted" };
    /** One component for both types, so a key that changes type keeps it mounted. */
    const Either = (props: ElementProps): ReactNode => {
      shown.set((props.element as { type: string }).type, props);
      return null;
    };
    const components = {
      text_question: Either,
      secret_question: Either,
    } as NonNullable<UseJourneyOptions["components"]>;
    async function drawing(elements: object[]) {
      const fake = heldTransport();
      await run(() => {
        const { transport } = fake;
        root.render(createElement(Journey, { transport, journey: "journey-1", components }));
      });
      await answer(fake, screenOf("patron_details", [...elements, go]));
      return fake;
    }
    const press = () =>
      run(() => {
        const buttons = Array.from(container.querySelectorAll("button")) as {
          textContent: string;
          click(): void;
        }[];
        buttons.find((each) => each.textContent === "Go")?.click();
      });
    const setter = (name: string) => shown.get(name)?.setValue;

    // Sabotage: a setter that stays the same function for its key turns these red.
    it.each([
      ["a secret question that becomes a text question", pin, open],
      ["a text question that becomes a secret question", open, pin],
    ])("%s gets another setValue, and not the value", async (_name, first, next) => {
      const fake = await drawing([first]);
      const before = setter(first.type);
      await type(first.type, secondPin);
      expect(shows(first.type, secondPin)).toBe(true);
      await press();
      await answer(fake, payload(screenOf("patron_details", [next, go])));
      expect(shows(next.type, next === open ? "none" : undefined)).toBe(true);
      expect(setter(next.type) === before).toBe(false);
    });

    const nested = { type: "row", key: "pin_row", elements: [pin] };
    // Sabotage: a secret question's setter that goes by its key alone turns the
    // third red; a text question's that writes to no secret one, the first;
    // typing that records nothing in the secret one, the second; and a
    // response that is not shown, the last.
    it.each([
      ["the secret one first, set through the other", [nested, open], open, [true, false, true]],
      ["the secret one first, set through it", [nested, open], pin, [true, false, true]],
      ["the secret one last, set through it", [open, nested], pin, [false, false, false]],
      ["the secret one last, set through the other", [open, nested], open, [false, true, true]],
    ])(
      "drawn at once, %s, goes to the first alone, and never from the secret one to the other",
      async (_name, elements, through, expected) => {
        const fake = await drawing(elements);
        await type(through.type, secondPin);
        const inSecret = shows("secret_question", secondPin);
        const inText = shows("text_question", secondPin);
        await press();
        expect([inSecret, inText, fake.responses()[0]?.library_pin === secondPin]).toEqual(
          expected,
        );
      },
    );
  });

  describe("a setValue kept after its screen is gone, where the next screen holds its key", () => {
    const open = { type: "text_question", key: "library_pin", label: "PIN" };
    const go = { type: "button", key: "go", label: "Go", outcome: "details_submitted" };
    const Kept = (props: ElementProps): ReactNode => {
      shown.set((props.element as { key: string }).key, props);
      return null;
    };

    // Sabotage: a secret question's setter that goes by its key alone turns the
    // first two red, and a text question's that asks for its own hook the last two.
    it.each([
      ["a secret question's records nothing", "a secret question", pin, pin, false],
      ["a secret question's records nothing", "a text question", pin, open, false],
      ["a text question's still records", "a secret question", open, pin, true],
      ["a text question's still records", "a text question", open, open, true],
    ])("%s in %s", async (_name, _later, first, later, records) => {
      const fake = heldTransport();
      const components = {
        text_question: Kept,
        secret_question: Kept,
      } as NonNullable<UseJourneyOptions["components"]>;
      await run(() => {
        const { transport } = fake;
        root.render(createElement(Journey, { transport, journey: "journey-1", components }));
      });
      await answer(fake, screenOf("patron_details", [first]));
      const kept = shown.get("library_pin")?.setValue;
      const press = (label: string) =>
        run(() => {
          const buttons = Array.from(container.querySelectorAll("button")) as {
            textContent: string;
            click(): void;
          }[];
          buttons.find((each) => each.textContent === label)?.click();
        });
      await press("Back");
      await answer(fake, payload(screenOf("card_choice", [later, go])));
      await run(() => kept?.(secondPin));
      expect(shows("library_pin", secondPin)).toBe(records);
      await press("Go");
      expect(fake.sentKeys()).toEqual([records ? ["library_pin"] : []]);
      expect(fake.responses().some((sent) => holdsPin(sent))).toBe(records);
    });
  });

  // React 18's legacy root draws each change in the call that makes it, so what
  // a component throws as it is drawn comes back to whoever made the change.
  describe.skipIf(!renderLegacy)(
    "on a legacy root, a component that throws as it is emptied",
    () => {
      /** Draws the PIN, and throws once what it held is gone. */
      function Brittle(props: { value: unknown; setValue(value: unknown): void }): ReactNode {
        const held = useRef(false);
        shown.set("pin", props);
        if (held.current && props.value === undefined) throw new Error("the host's component");
        held.current = props.value !== undefined;
        return null;
      }
      const components = { secret_question: Brittle } as NonNullable<
        UseJourneyOptions["components"]
      >;
      /** A question React draws again for its own state alone. */
      const Alone = memo((props: { handle: JourneyHandle }) =>
        createElement(Brittle, useQuestion(props.handle, asElement(pin))),
      );

      const pause = () => new Promise((done) => setTimeout(done, 20));
      /** Holds that the Journey drew the next screen, and that nothing failed it. */
      const stillOnCard = (snapshot: JourneySnapshot | undefined) =>
        expect([
          snapshot?.status === "screen",
          snapshot?.answer === card,
          snapshot?.error === null,
        ]).toEqual([true, true, true]);

      async function emptiedBy(
        lay: Lay,
        step: (
          fake: ReturnType<typeof heldTransport>,
          draw: (more: Partial<UseJourneyOptions>) => void,
        ) => Promise<void>,
      ) {
        const fake = heldTransport();
        const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
        environment.IS_REACT_ACT_ENVIRONMENT = false;
        const box = doc.createElement("div") as { textContent: string };
        const options = { transport: fake.transport, journey: "journey-1", components };
        const draw = (more: Partial<UseJourneyOptions>) =>
          renderLegacy?.(createElement(Host, { options: { ...options, ...more }, lay }), box);
        try {
          draw({});
          await pause();
          fake.last().resolve(details);
          await pause();
          shown.get("pin")?.setValue(typedPin);
          expect(shows("pin", typedPin)).toBe(true);
          const { machine } = internalsOf(handle()) ?? {};
          await step(fake, draw);
          await pause();
          return { text: box.textContent, snapshot: machine?.getSnapshot() };
        } finally {
          unmountComponentAtNode?.(box);
          environment.IS_REACT_ACT_ENVIRONMENT = true;
          // React logs that the root is a legacy one, and what a render threw.
          const logged = consoles.flatMap((spy) => spy.mock.calls.flat().map(String));
          expect(logged.some((text) => pins.some((typed) => text.includes(typed)))).toBe(false);
          for (const spy of consoles) spy.mockClear();
        }
      }

      const goesBack = (lay: Lay) =>
        emptiedBy(lay, async (fake) => {
          handle().back();
          await pause();
          fake.last().resolve(payload(card));
          await pause();
        });

      // Sabotage: having React draw the question empty before the subscribers are
      // told turns this red: the component throws on a screen already left.
      it("is never drawn empty, and the next screen is drawn", async () => {
        const { text, snapshot } = await goesBack((one) => {
          const { answer: drawn } = one;
          if (drawn?.__typename !== "JourneyScreen") return null;
          return [
            createElement("p", { key: "title" }, drawn.screen.key),
            createElement(ElementList, {
              key: "elements",
              handle: one,
              elements: drawn.elements.filter((element) => element.type === "secret_question"),
            }),
          ];
        });
        expect(text).toBe("card_choice");
        stillOnCard(snapshot);
      });

      // Sabotage: calling what a hearer left to do with no guard turns this red:
      // what the component throws fails the Journey.
      it("leaves the Journey on the next screen where the host drew it from a kept handle", async () => {
        const { snapshot } = await goesBack(
          pinning((one) => createElement(Alone, { handle: one })),
        );
        stillOnCard(snapshot);
      });

      // Sabotage: having React draw what a rebuild emptied with no guard turns
      // this red.
      it("rejects nothing where a rebuild empties it", async () => {
        const rejected: unknown[] = [];
        const { process } = globalThis as unknown as {
          process: Record<
            "on" | "off",
            (event: string, listener: (reason: unknown) => void) => void
          >;
        };
        const onRejected = (reason: unknown) => rejected.push(reason);
        process.on("unhandledRejection", onRejected);
        try {
          const lay = pinning((one) => createElement(Alone, { handle: one }));
          await emptiedBy(lay, async (_fake, draw) => {
            draw({ polling: { floorMs: 2000 } });
            await pause();
          });
          expect(shows("pin", undefined)).toBe(true);
          expect(rejected.length).toBe(0);
        } finally {
          process.off("unhandledRejection", onRejected);
        }
      });
    },
  );

  describe("two mounts of one question", () => {
    const pair =
      (...names: string[]): Lay =>
      (one) =>
        createElement(Fragment, null, ...names.map((name) => ask(one, name)));

    // Sabotage: keeping one hook per key, the last mounted, turns this red.
    it("hold one value, whichever is typed into and whichever unmounts", async () => {
      for (const [left, gone] of [
        ["first", "second"],
        ["second", "first"],
      ] as const) {
        const fake = heldTransport();
        const options = { transport: fake.transport, journey: `journey-${left}` };
        await render(options, pair("first", "second"));
        await answer(fake, details);
        await type("first", typedPin);
        expect([shows("first", typedPin), shows("second", typedPin)]).toEqual([true, true]);
        await type(gone, secondPin);
        expect([shows("first", secondPin), shows("second", secondPin)]).toEqual([true, true]);
        await render(options, pair(left));
        expect(shows(left, secondPin)).toBe(true);
        await submit();
        expect(fake.responses()[0]?.library_pin === secondPin).toBe(true);
        await answer(fake, payload(null, [finding], `journey-${left}`));
        expect(shows(left, undefined)).toBe(true);
      }
    });

    // Sabotage: dropping the effect that shares the value turns this red.
    it("hold one value when the second mounts after the first was typed into", async () => {
      const { fake, options } = await onDetails({}, pair("pin"));
      await render(options, pair("pin", "second"));
      expect(shows("second", typedPin)).toBe(true);
      await submit();
      await answer(fake, payload(null, [finding]));
      expect([shows("pin", undefined), shows("second", undefined)]).toEqual([true, true]);
    });

    // Sabotage: sharing with every hook of the key, and not with those at the
    // visit the machine is on alone, turns this red.
    it("hand nothing to a question still drawn from a handle of the last screen", async () => {
      let first: JourneyHandle | null = null;
      const lay =
        (...names: string[]): Lay =>
        (one) => {
          if (first === null && one.answer !== null) first = one;
          return [ask(first ?? one, "kept"), ...names.map((name) => ask(one, name))];
        };
      const { fake, options } = await onDetails({}, lay("pin"));
      await run(() => handle().back());
      await answer(fake, payload(card));
      await type("pin", secondPin);
      renders = [];
      await render(options, lay("pin", "later"));
      expect(shows("later", secondPin)).toBe(true);
      expect(shows("kept", undefined)).toBe(true);
      expect(renders.some((one) => one.name === "kept" && holdsPin(one.value))).toBe(false);
    });

    it("hold one response where the question is not secret", async () => {
      const fake = heldTransport();
      await render({ transport: fake.transport, journey: "journey-1" }, (one) => [
        ask(one, "first", firstName),
        ask(one, "second", firstName),
      ]);
      await answer(fake, details);
      await type("second", "Ada");
      expect([shown.get("first")?.value, shown.get("second")?.value]).toEqual(["Ada", "Ada"]);
      await submit();
      expect(fake.responses()).toEqual([{ first_name: "Ada" }]);
    });
  });
}
