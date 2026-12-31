// @vitest-environment jsdom

// `useJourney` and the registry, as both bindings build them (ADR-0001,
// Decisions 5, 7, 8, 9, 11, 12 and 14, and "TypeScript signatures"), driven
// through React DOM in jsdom over a transport whose calls are recorded and
// held until the test answers them. The answers are the Journey fixtures
// under test/fixtures/journeys/, read unchanged.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Activity,
  act,
  type ComponentType,
  createElement,
  type ReactNode,
  StrictMode,
  useEffect,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JourneyElement } from "../src/core/elements.generated.js";
import type { JourneyAnswer, JourneyPayload } from "../src/core/envelope.js";
import { type PollingOptions, pollingDefaults } from "../src/core/journey.js";
import type { JourneyTransport, Responses } from "../src/core/transport.js";
import { ElementList, ElementView } from "../src/hooks/elements.js";
import type {
  ComponentMap,
  ElementProps,
  JourneyHandle,
  UseJourneyOptions,
} from "../src/hooks/types.js";
import { createUseJourney, internalsOf, registry } from "../src/hooks/use-journey.js";
import * as dom from "../src/react/index.js";
import { watchVisibility } from "../src/react/visibility.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Under jsdom the module's own URL is not a file URL, so the fixtures are
// found from the directory the suite runs in, the repository's root.
const fixturesDir = join(process.cwd(), "test", "fixtures", "journeys");

/** The `data` of a fixture's recorded response: its one root field. */
function fixture<T>(file: string): T {
  const text = readFileSync(join(fixturesDir, file), "utf8");
  const data = (JSON.parse(text) as { data: Record<string, T> }).data;
  return Object.values(data)[0] as T;
}

const registrationStart = fixture<JourneyPayload>("registration-start.json");
const branchScreen = fixture<JourneyAnswer>("home-branch-with-set.json");
const waiting = fixture<JourneyAnswer>("onboarding-waiting.json");
const waitingDone = fixture<JourneyAnswer>("onboarding-waiting-done.json");

interface Call {
  operation: string;
  request: Record<string, unknown>;
  resolve(value: unknown): void;
}

/** A transport whose calls are recorded and held until the test answers them. */
function fakeTransport(options: { draft?: boolean } = {}) {
  const calls: Call[] = [];
  const hold =
    (operation: string) =>
    (request: Record<string, unknown>): Promise<never> =>
      new Promise((resolve) => {
        calls.push({ operation, request, resolve: resolve as (value: unknown) => void });
      });
  const transport = {
    start: hold("start"),
    read: hold("read"),
    submit: hold("submit"),
    back: hold("back"),
    ...(options.draft ? { draft: hold("draft") } : {}),
  } as unknown as JourneyTransport;
  const of = (operation: string) => calls.filter((call) => call.operation === operation);
  async function answer(value: unknown): Promise<void> {
    const call = calls[calls.length - 1];
    if (!call) throw new Error("no call to answer");
    await act(async () => {
      call.resolve(value);
      await settled();
    });
  }
  return { transport, calls, of, answer };
}

async function settled(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

/** The document jsdom provides, typed as much as these tests read of it. */
interface TestDocument {
  createElement(tag: string): object;
  visibilityState: string;
  dispatchEvent(event: object): boolean;
}
const doc = (globalThis as unknown as { document: TestDocument }).document;
const EventOf = (globalThis as unknown as { Event: new (type: string) => object }).Event;

const roots: Root[] = [];

afterEach(async () => {
  for (const mounted of roots.splice(0)) await act(async () => mounted.unmount());
  vi.useRealTimers();
});

/** Renders `content` into a fresh container. */
async function render(content: ReactNode): Promise<void> {
  const mounted = createRoot(doc.createElement("div") as Parameters<typeof createRoot>[0]);
  roots.push(mounted);
  await act(async () => {
    mounted.render(content);
    await settled();
  });
}

/** Mounts `useJourney` with `options`; answers the latest handle it answered. */
async function mount(
  useJourney: (options: UseJourneyOptions) => JourneyHandle,
  options: UseJourneyOptions,
  draw = false,
  strict = false,
): Promise<{ current: () => JourneyHandle }> {
  let latest: JourneyHandle | null = null;
  function Probe(): ReactNode {
    const handle = useJourney(options);
    latest = handle;
    const { answer } = handle;
    if (!draw || answer === null || answer.__typename !== "JourneyScreen") return null;
    return createElement(ElementList, { handle, elements: answer.elements });
  }
  const probe = createElement(Probe);
  await render(strict ? createElement(StrictMode, null, probe) : probe);
  return {
    current: () => {
      if (latest === null) throw new Error("the hook never rendered");
      return latest;
    },
  };
}

/** What each component in a test registry was last handed, by element key. */
let seen: Map<string, ElementProps>;
/** Which component last drew each element, by element key. */
let drawnBy: Map<string, string>;

beforeEach(() => {
  seen = new Map();
  drawnBy = new Map();
});

/** A component that records its props and draws its children. */
function recorder(name: string): (props: ElementProps) => ReactNode {
  return (props: ElementProps): ReactNode => {
    const { key } = props.element as { key?: string };
    seen.set(key ?? name, props);
    drawnBy.set(key ?? name, name);
    return createElement("span", { "data-by": name }, props.children);
  };
}

/**
 * A map registering the branch picker, a host type this file does not add to
 * `HostElements` (an augmentation would reach every test compiled with it);
 * `test/host-types/branch-picker.ts` proves the typed path.
 */
function hostMap(name: string): ComponentMap {
  return { branch_picker: recorder(name) } as unknown as ComponentMap;
}

/** riddler's twelve types, each drawn by a recorder: a stand-in for a binding's defaults. */
const allTypes = [
  "heading",
  "text",
  "image",
  "divider",
  "link",
  "text_question",
  "choice_question",
  "boolean_question",
  "secret_question",
  "button",
  "group",
  "row",
];
const defaults = Object.fromEntries(allTypes.map((type) => [type, recorder(`default:${type}`)]));
const useTestJourney = createUseJourney(defaults);

const start = { path: "patron_registration", scope: { kind: "branch", id: "central" } };

/** The patron-registration Journey started and its first screen drawn through the registry. */
async function onRegistration(options: Partial<UseJourneyOptions> = {}) {
  const fake = fakeTransport({ draft: options.drafts === true });
  const hook = await mount(useTestJourney, { transport: fake.transport, start, ...options }, true);
  await fake.answer(registrationStart);
  return { fake, hook };
}

/** Records `value` through the component the registry drew for `key`. */
async function type(key: string, value: unknown): Promise<void> {
  const props = seen.get(key);
  if (!props) throw new Error(`nothing drew ${key}`);
  await act(async () => {
    props.setValue(value);
    await settled();
  });
}

describe("useJourney", () => {
  it("starts a Journey and answers its status and answer from the core's snapshot", async () => {
    const fake = fakeTransport();
    const hook = await mount(useTestJourney, { transport: fake.transport, start });
    expect(fake.of("start")).toHaveLength(1);
    expect(fake.of("start")[0]?.request).toEqual({ ...start, supports: ["riddler.screens/2"] });
    expect(hook.current().status).toBe("loading");
    await fake.answer(registrationStart);
    const handle = hook.current();
    expect(handle.status).toBe("screen");
    expect(handle.answer).toEqual(registrationStart.answer);
    expect(handle.findings).toEqual([]);
    expect(handle.blocked).toBe(false);
  });

  it("answers exactly the handle the record declares", async () => {
    const fake = fakeTransport();
    const hook = await mount(useTestJourney, { transport: fake.transport, start });
    expect(Object.keys(hook.current()).sort()).toEqual(
      ["answer", "back", "blocked", "findings", "setResponse", "status", "submit"].sort(),
    );
  });

  it("resumes the Journey it is handed, and prefers it to a start", async () => {
    const fake = fakeTransport();
    await mount(useTestJourney, { transport: fake.transport, journey: "journey-7", start });
    expect(fake.of("start")).toHaveLength(0);
    expect(fake.of("read")[0]?.request).toEqual({
      journey: "journey-7",
      supports: ["riddler.screens/2"],
    });
  });

  it("asks nothing when it is handed neither a Journey nor a start", async () => {
    const fake = fakeTransport();
    const hook = await mount(useTestJourney, { transport: fake.transport });
    expect(fake.calls).toHaveLength(0);
    expect(hook.current().status).toBe("idle");
  });

  // Sabotage: dropping the guard on `begun` turns this red: the development
  // double effect starts a second Journey.
  it("starts one Journey under React's development double effect", async () => {
    const fake = fakeTransport();
    await mount(useTestJourney, { transport: fake.transport, start }, false, true);
    expect(fake.of("start")).toHaveLength(1);
  });

  // Sabotage: starting again whenever the machine is rebuilt turns this red.
  it("resumes the Journey it started, not a new one, when a new set rebuilds the machine", async () => {
    const fake = fakeTransport();
    let latest: JourneyHandle | null = null;
    function Probe(props: { sets: readonly string[] }): ReactNode {
      latest = useTestJourney({ transport: fake.transport, start, sets: props.sets });
      return null;
    }
    await render(createElement(Probe, { sets: [] }));
    await fake.answer(registrationStart);
    const mounted = roots[roots.length - 1] as Root;
    await act(async () => {
      mounted.render(createElement(Probe, { sets: ["library.kinds/1"] }));
      await settled();
    });
    expect(fake.of("start")).toHaveLength(1);
    expect(fake.of("read")[0]?.request).toEqual({
      journey: registrationStart.journey,
      supports: ["riddler.screens/2", "library.kinds/1"],
    });
    await fake.answer(registrationStart.answer);
    expect((latest as JourneyHandle | null)?.status).toBe("screen");
  });

  /** A probe whose sets the test changes by rendering it again. */
  async function withSets(fake: ReturnType<typeof fakeTransport>) {
    let latest: JourneyHandle | null = null;
    function Probe(props: { sets: readonly string[] }): ReactNode {
      latest = useTestJourney({ transport: fake.transport, start, sets: props.sets });
      return null;
    }
    await render(createElement(Probe, { sets: [] }));
    const mounted = roots[roots.length - 1] as Root;
    return {
      current: () => latest as JourneyHandle | null,
      async rerender(sets: readonly string[]): Promise<void> {
        await act(async () => {
          mounted.render(createElement(Probe, { sets }));
          await settled();
        });
      },
    };
  }

  // Sabotage: starting on the rebuilt machine without waiting for the last
  // machine's start turns this red: a second Journey is started.
  it("starts no second Journey when the machine is rebuilt before the start answers", async () => {
    const fake = fakeTransport();
    const probe = await withSets(fake);
    await probe.rerender(["library.kinds/1"]);
    expect(fake.of("start")).toHaveLength(1);
    expect(fake.of("read")).toHaveLength(0);
    await fake.answer(registrationStart);
    expect(fake.of("start")).toHaveLength(1);
    expect(fake.of("read")).toHaveLength(1);
    expect(fake.of("read")[0]?.request).toEqual({
      journey: registrationStart.journey,
      supports: ["riddler.screens/2", "library.kinds/1"],
    });
    await fake.answer(registrationStart.answer);
    expect(probe.current()?.status).toBe("screen");
    expect(probe.current()?.answer).toEqual(registrationStart.answer);
  });

  // Sabotage: resuming on the rebuilt machine whether or not its effect is
  // still live turns this red.
  it("resumes nothing once unmounted while the last start was still in flight", async () => {
    const fake = fakeTransport();
    const probe = await withSets(fake);
    await probe.rerender(["library.kinds/1"]);
    const mounted = roots.pop() as Root;
    await act(async () => mounted.unmount());
    await fake.answer(registrationStart);
    expect(fake.of("read")).toHaveLength(0);
    expect(fake.of("start")).toHaveLength(1);
  });

  it("starts again when the machine is rebuilt after a start that failed", async () => {
    const fake = fakeTransport();
    const probe = await withSets(fake);
    await fake.answer({ not: "a payload" });
    expect(probe.current()?.status).toBe("failed");
    await probe.rerender(["library.kinds/1"]);
    expect(fake.of("start")).toHaveLength(2);
    expect(fake.of("start")[1]?.request.supports).toEqual(["riddler.screens/2", "library.kinds/1"]);
    await fake.answer(registrationStart);
    expect(probe.current()?.status).toBe("screen");
  });

  // Sabotage: reading only the last machine's own Journey, not the one the
  // machines before it held, turns this red: a second Journey is started.
  it("starts one Journey when the machine is rebuilt several times before the start answers", async () => {
    const fake = fakeTransport();
    const probe = await withSets(fake);
    await probe.rerender(["library.kinds/1"]);
    await probe.rerender(["library.kinds/1", "library.onboarding/1"]);
    await probe.rerender(["library.onboarding/1"]);
    expect(fake.calls).toHaveLength(1);
    await fake.answer(registrationStart);
    expect(fake.of("start")).toHaveLength(1);
    expect(fake.of("read")).toHaveLength(1);
    expect(fake.of("read")[0]?.request).toEqual({
      journey: registrationStart.journey,
      supports: ["riddler.screens/2", "library.onboarding/1"],
    });
    await fake.answer(registrationStart.answer);
    expect(probe.current()?.status).toBe("screen");
  });

  // Sabotage: beginning on the rebuilt machine at once, without waiting for
  // the last machine's resume, turns this red: two reads are in flight.
  it("starts nothing and resumes the Journey when the machine is rebuilt before a resume answers", async () => {
    const fake = fakeTransport();
    let latest: JourneyHandle | null = null;
    function Probe(props: { sets: readonly string[] }): ReactNode {
      latest = useTestJourney({
        transport: fake.transport,
        journey: "journey-7",
        sets: props.sets,
      });
      return null;
    }
    await render(createElement(Probe, { sets: [] }));
    const mounted = roots[roots.length - 1] as Root;
    await act(async () => {
      mounted.render(createElement(Probe, { sets: ["library.kinds/1"] }));
      await settled();
    });
    expect(fake.calls).toHaveLength(1);
    await fake.answer(registrationStart.answer);
    expect(fake.of("start")).toHaveLength(0);
    expect(fake.of("read")).toHaveLength(2);
    expect(fake.of("read")[1]?.request).toEqual({
      journey: "journey-7",
      supports: ["riddler.screens/2", "library.kinds/1"],
    });
    await fake.answer(registrationStart.answer);
    expect((latest as JourneyHandle | null)?.status).toBe("screen");
  });

  // Sabotage: setting the effect up again without beginning a machine whose
  // turn came while it was hidden turns this red: the hook stays idle.
  it("resumes the Journey once shown again when the start answered while an Activity hid it", async () => {
    const fake = fakeTransport();
    let latest: JourneyHandle | null = null;
    function Probe(props: { sets: readonly string[] }): ReactNode {
      latest = useTestJourney({ transport: fake.transport, start, sets: props.sets });
      return null;
    }
    // The typings make `children` required; it is passed as the third argument.
    const Hiding = Activity as ComponentType<{ mode: "visible" | "hidden"; children?: ReactNode }>;
    const shown = (mode: "visible" | "hidden", sets: readonly string[]) =>
      createElement(Hiding, { mode }, createElement(Probe, { sets }));
    await render(shown("visible", []));
    const mounted = roots[roots.length - 1] as Root;
    const show = async (mode: "visible" | "hidden", sets: readonly string[]) =>
      act(async () => {
        mounted.render(shown(mode, sets));
        await settled();
      });
    await show("visible", ["library.kinds/1"]);
    await show("hidden", ["library.kinds/1"]);
    await fake.answer(registrationStart);
    expect(fake.of("read")).toHaveLength(0);
    await show("visible", ["library.kinds/1"]);
    expect(fake.of("start")).toHaveLength(1);
    expect(fake.of("read")).toHaveLength(1);
    expect(fake.of("read")[0]?.request).toEqual({
      journey: registrationStart.journey,
      supports: ["riddler.screens/2", "library.kinds/1"],
    });
    await fake.answer(registrationStart.answer);
    expect((latest as JourneyHandle | null)?.status).toBe("screen");
  });

  // Sabotage: building the machine on the host's transport itself, in place
  // of the one that follows it, turns this red: every render starts again.
  it("builds no new machine for a transport passed inline, and calls the latest one", async () => {
    const first = fakeTransport();
    const second = fakeTransport();
    let latest: JourneyHandle | null = null;
    function Probe(props: { use: JourneyTransport }): ReactNode {
      latest = useTestJourney({ transport: { ...props.use }, start });
      return null;
    }
    await render(createElement(Probe, { use: first.transport }));
    await first.answer(registrationStart);
    const mounted = roots[roots.length - 1] as Root;
    await act(async () => {
      mounted.render(createElement(Probe, { use: second.transport }));
      await settled();
    });
    expect(first.of("start")).toHaveLength(1);
    expect(second.calls).toHaveLength(0);
    await act(async () => {
      (latest as JourneyHandle | null)?.submit("details_submitted");
      await settled();
    });
    expect(first.of("submit")).toHaveLength(0);
    expect(second.of("submit")).toHaveLength(1);
  });

  // Sabotage: building the machine without the host's `sets` turns this red.
  it("names riddler.screens/2 and then every set the host passes, in supports, on every request", async () => {
    const fake = fakeTransport();
    const hook = await mount(useTestJourney, {
      transport: fake.transport,
      journey: "journey-3",
      sets: ["library.onboarding/1", "library.kinds/1"],
      components: hostMap("host:branch_picker"),
    });
    await fake.answer(branchScreen);
    await act(async () => {
      hook.current().back();
      await settled();
    });
    await fake.answer({ journey: "journey-3", answer: branchScreen, findings: [] });
    await act(async () => {
      hook.current().submit("branch_picked");
      await settled();
    });
    const operations = fake.calls.map((call) => call.operation);
    expect(operations).toEqual(["read", "back", "submit"]);
    for (const call of fake.calls) {
      expect(call.request.supports).toEqual([
        "riddler.screens/2",
        "library.onboarding/1",
        "library.kinds/1",
      ]);
    }
  });
});

describe("the registry", () => {
  it("is the binding's defaults with the host's components merged over them", () => {
    const mine = recorder("host:button");
    const map = registry({ heading: recorder("default:heading") }, { button: mine });
    expect(Object.keys(map).sort()).toEqual(["button", "heading"]);
    expect(map.button).toBe(mine);
    expect(registry({ a: mine })).toEqual({ a: mine });
  });

  // Sabotage: handing the core the binding's defaults as `draws` in place of
  // the merged registry's keys turns the second half red.
  it("hands the core the types it draws: a host's own type added draws its screen", async () => {
    const without = fakeTransport();
    const blocked = await mount(useTestJourney, {
      transport: without.transport,
      journey: "journey-3",
    });
    await without.answer(branchScreen);
    expect(blocked.current().blocked).toBe(true);

    const fake = fakeTransport();
    const hook = await mount(
      useTestJourney,
      {
        transport: fake.transport,
        journey: "journey-3",
        components: hostMap("host:branch_picker"),
      },
      true,
    );
    await fake.answer(branchScreen);
    expect(hook.current().blocked).toBe(false);
    expect(drawnBy.get("home_branch")).toBe("host:branch_picker");
  });

  it("draws an element with the host's component where it replaces a default", async () => {
    const mine = recorder("host:button");
    const { hook } = await onRegistration({ components: { button: mine } });
    expect(hook.current().blocked).toBe(false);
    expect(internalsOf(hook.current())?.components.button).toBe(mine);
    expect(drawnBy.get("details_continue")).toBe("host:button");
    expect(seen.get("details_continue")?.element).toMatchObject({
      type: "button",
      outcome: "details_submitted",
    });
    expect(drawnBy.get("details_heading")).toBe("default:heading");
  });

  it("hands a group and a row their elements drawn through the registry", async () => {
    await onRegistration();
    expect(seen.get("address_group")?.children).not.toBeNull();
    expect(seen.get("address_row")?.children).not.toBeNull();
    expect(seen.get("city")?.element).toMatchObject({ type: "text_question" });
    expect(seen.get("details_heading")?.children).toBeNull();
  });

  it("draws nothing for an element whose type it does not hold", async () => {
    const fake = fakeTransport();
    await mount(useTestJourney, { transport: fake.transport, journey: "journey-3" }, true);
    await fake.answer(branchScreen);
    expect(seen.get("home_branch")).toBeUndefined();
    expect(seen.get("home_branch_intro")).toBeDefined();
  });
});

describe("a replacement cannot drop the rules in the core and the hooks", () => {
  let presses = 0;

  /** A button that presses on every render, whatever it is handed. */
  function Insistent(props: ElementProps): ReactNode {
    useEffect(() => {
      presses += 1;
      props.press();
    });
    return null;
  }

  // Sabotage: letting the hook's submit reach the transport on a blocked
  // screen turns this red.
  it("a button that presses on a blocked screen sends no submit, and Back still goes", async () => {
    const fake = fakeTransport();
    const hook = await mount(
      useTestJourney,
      {
        transport: fake.transport,
        journey: "journey-3",
        components: { button: Insistent },
      },
      true,
    );
    await fake.answer(branchScreen);
    expect(hook.current().blocked).toBe(true);
    expect(presses).toBeGreaterThan(0);
    expect(fake.of("submit")).toHaveLength(0);
    await act(async () => {
      hook.current().back();
      await settled();
    });
    expect(fake.of("back")).toHaveLength(1);
  });

  it("a component is told the screen is blocked, and press submits its outcome when it is not", async () => {
    const fake = fakeTransport();
    await mount(useTestJourney, { transport: fake.transport, journey: "journey-3" }, true);
    await fake.answer(branchScreen);
    expect(seen.get("home_branch_register")?.blocked).toBe(true);

    const { fake: open } = await onRegistration();
    expect(seen.get("details_continue")?.blocked).toBe(false);
    await act(async () => {
      seen.get("details_continue")?.press();
      seen.get("details_heading")?.press();
      await settled();
    });
    expect(open.of("submit")).toHaveLength(1);
    expect(open.of("submit")[0]?.request.outcome).toBe("details_submitted");
  });
});

describe("what the visitor types", () => {
  it("is held by each question's hook and sent in the submit's responses, at any depth", async () => {
    const { fake, hook } = await onRegistration();
    await type("first_name", "Ada");
    await type("city", "Eastfield");
    expect(seen.get("first_name")?.value).toBe("Ada");
    expect(seen.get("city")?.value).toBe("Eastfield");
    expect(JSON.stringify(internalsOf(hook.current())?.snapshot)).not.toContain("Eastfield");
    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    expect(fake.of("submit")[0]?.request.responses).toEqual({
      first_name: "Ada",
      city: "Eastfield",
    });
  });

  it("takes setResponse for a question no component draws, and drops one for no drawn question", async () => {
    const fake = fakeTransport();
    const hook = await mount(useTestJourney, { transport: fake.transport, start });
    await act(async () => {
      hook.current().setResponse("first_name", "early");
      await settled();
    });
    await fake.answer(registrationStart);
    await act(async () => {
      hook.current().setResponse("not_on_this_screen", "stray");
      await settled();
    });
    await act(async () => {
      hook.current().setResponse("email", "ada@example.org");
      hook.current().setResponse("library_pin", "1234");
      hook.current().submit("details_submitted");
      await settled();
    });
    expect(fake.of("submit")[0]?.request.responses).toEqual({ email: "ada@example.org" });
  });

  it("hands a question's hook the value setResponse records", async () => {
    const { hook } = await onRegistration();
    await act(async () => {
      hook.current().setResponse("first_name", "Grace");
      await settled();
    });
    expect(seen.get("first_name")?.value).toBe("Grace");
  });

  it("is undefined, and setValue does nothing, for an element that is not a question", async () => {
    const { fake, hook } = await onRegistration();
    expect(seen.get("details_heading")?.value).toBeUndefined();
    await type("details_heading", "ignored");
    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    expect(fake.of("submit")[0]?.request.responses).toEqual({});
  });

  it("is dropped when another screen is drawn", async () => {
    const { fake, hook } = await onRegistration();
    await act(async () => {
      hook.current().setResponse("email", "ada@example.org");
      await settled();
    });
    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    await fake.answer({
      journey: registrationStart.journey,
      answer: { ...(registrationStart.answer as object), screen: { key: "next", title: null } },
      findings: [],
    });
    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    expect(fake.of("submit")[1]?.request.responses).toEqual({});
  });
});

describe("a secret question", () => {
  // Sabotage: sending a secret question's value through the store's own
  // responses turns the snapshot and draft halves red.
  it("is held by its own hook alone, sent in the submit, and cleared after it", async () => {
    const { fake, hook } = await onRegistration({ drafts: true });
    await type("library_pin", "4321");
    expect(seen.get("library_pin")?.value).toBe("4321");
    expect(JSON.stringify(internalsOf(hook.current())?.snapshot)).not.toContain("4321");
    await act(async () => {
      hook.current().setResponse("library_pin", "9876");
      await settled();
    });
    expect(seen.get("library_pin")?.value).toBe("9876");
    expect(fake.of("draft")).toHaveLength(0);

    await type("first_name", "Ada");
    const drafted = fake.of("draft")[0]?.request.draft as Responses;
    expect(drafted).toEqual({ first_name: "Ada" });

    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    const sent = fake.of("submit")[0];
    expect(sent?.request.responses).toEqual({ first_name: "Ada", library_pin: "9876" });
    expect(seen.get("library_pin")?.value).toBe("9876");
    // The server refuses the submit with a finding, so the screen stays drawn.
    const finding = {
      code: "too_short",
      message: "is too short",
      field: null,
      elementKey: "library_pin",
      position: null,
      authorMessage: null,
    };
    await fake.answer({ journey: registrationStart.journey, answer: null, findings: [finding] });
    expect(hook.current().status).toBe("screen");
    expect(seen.get("library_pin")?.findings).toEqual([finding]);
    expect(seen.get("library_pin")?.value).toBeUndefined();
    expect(JSON.stringify(internalsOf(hook.current())?.snapshot)).not.toContain("9876");
  });

  it("keeps what was typed when the core refuses the submit before the transport", async () => {
    const fake = fakeTransport();
    const hook = await mount(
      useTestJourney,
      { transport: fake.transport, journey: "journey-3" },
      true,
    );
    const blockedWithSecret = {
      ...(branchScreen as object),
      elements: [
        ...(branchScreen as { elements: JourneyElement[] }).elements,
        { type: "secret_question", key: "library_pin", label: "PIN", held: false },
      ],
    };
    await fake.answer(blockedWithSecret);
    await type("library_pin", "4321");
    await act(async () => {
      hook.current().submit("branch_picked");
      await settled();
    });
    expect(fake.of("submit")).toHaveLength(0);
    expect(seen.get("library_pin")?.value).toBe("4321");
  });

  it("sends no draft unless the host turns drafts on", async () => {
    const fake = fakeTransport({ draft: true });
    await mount(useTestJourney, { transport: fake.transport, start }, true);
    await fake.answer(registrationStart);
    await type("first_name", "Ada");
    expect(fake.of("draft")).toHaveLength(0);
  });
});

describe("a screen and what was typed on it", () => {
  it("clears a secret question after a submit the server takes", async () => {
    const { fake, hook } = await onRegistration();
    await type("library_pin", "4321");
    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    // Taken, and answered with the same screen drawn again.
    await fake.answer(registrationStart);
    expect(hook.current().status).toBe("screen");
    expect(seen.get("library_pin")?.value).toBeUndefined();
  });

  // Sabotage: keying the drawn elements by the element's key alone, with the
  // place left out of what `useQuestion` holds its value by, turns this red:
  // the next screen's question keeps what was typed. Either one alone holds.
  it("starts each question on the next screen with a hook of its own", async () => {
    const { fake, hook } = await onRegistration();
    await type("first_name", "Ada");
    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    await fake.answer({
      journey: registrationStart.journey,
      answer: { ...(registrationStart.answer as object), screen: { key: "next", title: null } },
      findings: [],
    });
    expect(seen.get("first_name")?.value).toBeUndefined();
  });
});

describe("a registered component on the next screen", () => {
  // Sabotage: keying the drawn elements by the element's key alone turns
  // this red: a component's own state outlives its screen.
  it("is mounted afresh, the same element key included", async () => {
    let mounts = 0;
    function Counting(): ReactNode {
      useEffect(() => {
        mounts += 1;
      }, []);
      return null;
    }
    const { fake, hook } = await onRegistration({ components: { secret_question: Counting } });
    expect(mounts).toBe(1);
    await act(async () => {
      hook.current().submit("details_submitted");
      await settled();
    });
    await fake.answer({
      journey: registrationStart.journey,
      answer: { ...(registrationStart.answer as object), screen: { key: "next", title: null } },
      findings: [],
    });
    expect(mounts).toBe(2);
  });
});

describe("polling in the React DOM binding", () => {
  let state = "visible";

  beforeEach(() => {
    state = "visible";
    Object.defineProperty(doc, "visibilityState", { configurable: true, get: () => state });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  async function show(next: string): Promise<void> {
    state = next;
    await act(async () => {
      doc.dispatchEvent(new EventOf("visibilitychange"));
      await settled();
    });
  }

  async function advance(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      await settled();
    });
  }

  // Sabotage: dropping the watch from the DOM binding's useJourney turns
  // this red: the hidden page keeps polling.
  it("pauses while the page is hidden, and reads once when it is shown again", async () => {
    const fake = fakeTransport();
    const hook = await mount(dom.useJourney, { transport: fake.transport, journey: "journey-5" });
    await fake.answer(waiting);
    expect(hook.current().status).toBe("waiting");
    await show("hidden");
    await advance(60000);
    expect(fake.of("read")).toHaveLength(1);
    await show("visible");
    expect(fake.of("read")).toHaveLength(2);
    await fake.answer(waitingDone);
    expect(hook.current().status).toBe("done");
  });

  it("starts paused on a page that is already hidden", async () => {
    state = "hidden";
    const fake = fakeTransport();
    await mount(dom.useJourney, { transport: fake.transport, journey: "journey-5" });
    await fake.answer(waiting);
    await advance(60000);
    expect(fake.of("read")).toHaveLength(1);
  });
});

describe("the polling option", () => {
  const waitingNoHint = { ...(waiting as object), retryAfterMs: null };

  beforeEach(() => {
    Object.defineProperty(doc, "visibilityState", { configurable: true, get: () => "visible" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  async function advance(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      await settled();
    });
  }

  /** The Journey `asked` for, `journey-5` resumed where absent, on `polling`; `rerender` passes another. */
  async function polled(
    polling: PollingOptions | undefined,
    asked: Pick<UseJourneyOptions, "journey" | "start"> = { journey: "journey-5" },
  ) {
    const fake = fakeTransport();
    let latest: JourneyHandle | null = null;
    function Probe(props: { polling: PollingOptions | undefined }): ReactNode {
      const handle = useTestJourney({
        transport: fake.transport,
        ...asked,
        ...(props.polling === undefined ? {} : { polling: props.polling }),
      });
      latest = handle;
      const { answer } = handle;
      if (answer === null || answer.__typename !== "JourneyScreen") return null;
      return createElement(ElementList, { handle, elements: answer.elements });
    }
    await render(createElement(Probe, { polling }));
    const mounted = roots[roots.length - 1] as Root;
    const current = (): JourneyHandle => {
      if (latest === null) throw new Error("the hook never rendered");
      return latest;
    };
    return {
      fake,
      current,
      machine: () => internalsOf(current())?.machine,
      async rerender(next: PollingOptions | undefined): Promise<void> {
        await act(async () => {
          mounted.render(createElement(Probe, { polling: next }));
          await settled();
        });
      },
    };
  }

  /** Holds that the next read is made `ms` after the waiting answer, and no sooner. */
  async function readsAfter(probe: Awaited<ReturnType<typeof polled>>, ms: number): Promise<void> {
    const before = probe.fake.of("read").length;
    await advance(ms - 1);
    expect(probe.fake.of("read")).toHaveLength(before);
    await advance(1);
    expect(probe.fake.of("read")).toHaveLength(before + 1);
  }

  // Sabotage: dropping `polling` from what the hook hands the core turns this
  // red, and so does handing the floor as the cap and the cap as the floor.
  it("hands the host's three numbers to the core", async () => {
    const probe = await polled({ floorMs: 2000, capMs: 4000, nullHintMs: 2500 });
    await probe.fake.answer({ ...(waiting as object), retryAfterMs: 10 });
    await readsAfter(probe, 2000);
    await probe.fake.answer({ ...(waiting as object), retryAfterMs: 9000 });
    await readsAfter(probe, 4000);
    await probe.fake.answer(waitingNoHint);
    await readsAfter(probe, 2500);
  });

  it("leaves each number the host does not pass, or passes invalid, at its default", async () => {
    const invalid = { floorMs: Number.NaN, capMs: -1, nullHintMs: Number.POSITIVE_INFINITY };
    for (const polling of [undefined, {}, invalid]) {
      const probe = await polled(polling);
      await probe.fake.answer({ ...(waiting as object), retryAfterMs: 10 });
      await readsAfter(probe, pollingDefaults.floorMs);
      await probe.fake.answer({ ...(waiting as object), retryAfterMs: 120000 });
      await readsAfter(probe, pollingDefaults.capMs);
      await probe.fake.answer(waitingNoHint);
      await readsAfter(probe, pollingDefaults.nullHintMs);
    }
  });

  // Sabotage: building the machine again whenever the `polling` object is a
  // new one turns this red.
  it("keeps the Journey and what was typed when an equal object is passed on a new render", async () => {
    const probe = await polled({ floorMs: 2000 }, { start });
    await probe.fake.answer(registrationStart);
    await type("first_name", "Ada");
    const machine = probe.machine();
    await probe.rerender({ floorMs: 2000 });
    await probe.rerender({ floorMs: 2000 });
    expect(probe.machine()).toBe(machine);
    expect(probe.fake.calls).toHaveLength(1);
    expect(seen.get("first_name")?.value).toBe("Ada");
  });

  // Sabotage: keying the machine on the numbers as the host wrote them, not
  // as the core reads them, turns this red.
  it("keeps the Journey when one invalid number, or none, takes the place of another", async () => {
    const probe = await polled(undefined);
    await probe.fake.answer(waiting);
    const machine = probe.machine();
    const { floorMs, capMs, nullHintMs } = pollingDefaults;
    for (const polling of [
      {},
      { floorMs: Number.NaN },
      { floorMs: -1, capMs: Number.POSITIVE_INFINITY },
      { nullHintMs: Number.NEGATIVE_INFINITY },
      { floorMs, capMs, nullHintMs },
      undefined,
    ]) {
      await probe.rerender(polling);
      expect(probe.machine()).toBe(machine);
    }
    expect(probe.fake.of("read")).toHaveLength(1);
  });

  // Sabotage: leaving any one of the three numbers out of what the machine is
  // keyed on turns this red.
  it("builds the machine again for each number that changes, and polls on the new one", async () => {
    const probe = await polled({ floorMs: 2000, capMs: 4000, nullHintMs: 2500 });
    await probe.fake.answer(waitingNoHint);
    const steps: [PollingOptions, number | null, number][] = [
      [{ floorMs: 3000, capMs: 4000, nullHintMs: 2500 }, 10, 3000],
      [{ floorMs: 3000, capMs: 6000, nullHintMs: 2500 }, 9000, 6000],
      [{ floorMs: 3000, capMs: 6000, nullHintMs: 3500 }, null, 3500],
    ];
    for (const [polling, retryAfterMs, wait] of steps) {
      const reads = probe.fake.of("read").length;
      await probe.rerender(polling);
      expect(probe.fake.of("read")).toHaveLength(reads + 1);
      await probe.fake.answer({ ...(waiting as object), retryAfterMs });
      await readsAfter(probe, wait);
      await probe.fake.answer(waitingNoHint);
    }
  });

  it("resumes the Journey it started when a number changes, and drops what was typed", async () => {
    const probe = await polled({ floorMs: 2000 }, { start });
    await probe.fake.answer(registrationStart);
    await type("first_name", "Ada");
    expect(seen.get("first_name")?.value).toBe("Ada");
    await probe.rerender({ floorMs: 3000 });
    expect(probe.fake.of("start")).toHaveLength(1);
    expect(probe.fake.of("read").map((call) => call.request.journey)).toEqual([
      registrationStart.journey,
    ]);
    await probe.fake.answer(registrationStart.answer);
    expect(probe.current().status).toBe("screen");
    expect(seen.get("first_name")?.value).toBeUndefined();
  });
});

describe("the page's visibility", () => {
  it("is not watched once the hook unmounts", async () => {
    const removed = vi.spyOn(
      doc as unknown as { removeEventListener(type: string, listener: unknown): void },
      "removeEventListener",
    );
    const fake = fakeTransport();
    await mount(dom.useJourney, { transport: fake.transport, journey: "journey-5" });
    const mounted = roots.pop() as Root;
    await act(async () => mounted.unmount());
    expect(removed.mock.calls.map((call) => call[0])).toContain("visibilitychange");
    removed.mockRestore();
  });

  it("is not watched where there is no document", () => {
    vi.stubGlobal("document", undefined);
    try {
      const pause = vi.fn();
      expect(watchVisibility(pause, () => {})).toBeUndefined();
      expect(pause).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("drawing an element", () => {
  it("refuses a handle useJourney did not answer", () => {
    const stranger = {
      status: "idle",
      answer: null,
      findings: [],
      blocked: false,
      submit() {},
      back() {},
      setResponse() {},
    } as JourneyHandle;
    expect(() =>
      ElementView({ handle: stranger, element: { type: "heading", key: "h" } as JourneyElement }),
    ).toThrow(TypeError);
  });
});
