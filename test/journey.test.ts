// The transport seam and the Journey's state machine, driven through a fake
// transport whose every call is held until the test settles it. The fixtures
// are patron registration's.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  JourneyAnswer,
  JourneyFinding,
  JourneyPayload,
  JourneyScopeInput,
} from "../src/core/envelope.js";
import * as core from "../src/core/index.js";
import {
  createJourneyMachine,
  elementKeys,
  type JourneyMachine,
  type JourneyScreenAnswer,
  type JourneySnapshot,
  supportsFor,
} from "../src/core/journey.js";
import { JourneyError, type JourneyTransport } from "../src/core/transport.js";

type Operation = "start" | "read" | "submit" | "back";

interface Held {
  operation: Operation;
  request: Record<string, unknown>;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
}

/** A transport whose calls are recorded and held until the test settles them. */
function fakeTransport() {
  const calls: Held[] = [];
  const hold =
    (operation: Operation) =>
    (request: object): Promise<never> =>
      new Promise((resolve, reject) => {
        calls.push({
          operation,
          request: request as Record<string, unknown>,
          resolve: resolve as (value: unknown) => void,
          reject,
        });
      });
  const transport = {
    start: hold("start"),
    read: hold("read"),
    submit: hold("submit"),
    back: hold("back"),
  } as unknown as JourneyTransport;
  /** Settles the last call with `value`, and waits for the machine to see it. */
  async function answer(value: unknown): Promise<void> {
    const call = calls[calls.length - 1];
    if (!call) throw new Error("no call to answer");
    call.resolve(value);
    await flush();
  }
  async function fail(reason: unknown): Promise<void> {
    const call = calls[calls.length - 1];
    if (!call) throw new Error("no call to fail");
    call.reject(reason);
    await flush();
  }
  return { transport, calls, answer, fail };
}

const flush = () => new Promise<void>((resolve) => queueMicrotask(() => resolve()));

const scope: JourneyScopeInput = { kind: "branch", id: "central" };

const nameScreen: JourneyScreenAnswer = {
  __typename: "JourneyScreen",
  screen: { key: "patron_name", title: "Your name" },
  elements: [
    {
      type: "group",
      key: "name_card",
      elements: [
        {
          type: "row",
          key: "name_row",
          elements: [
            { type: "text_question", key: "given_name", label: "Given name" },
            { type: "text_question", key: "family_name", label: "Family name" },
          ],
        },
      ],
    },
    { type: "button", key: "name_next", label: "Continue", outcome: "next" },
  ] as unknown as JourneyScreenAnswer["elements"],
  moves: { outcomes: ["next"], back: true },
  progress: { step: 1, of: 3 },
  hash: null,
};

const pinScreen: JourneyScreenAnswer = {
  ...nameScreen,
  screen: { key: "library_pin", title: null },
  elements: [
    { type: "secret_question", key: "library_pin", label: "PIN", held: false },
  ] as unknown as JourneyScreenAnswer["elements"],
  moves: { outcomes: ["next"], back: false },
};

const waiting: JourneyAnswer = {
  __typename: "JourneyWaiting",
  reason: "card_printing",
  retryAfterMs: 5000,
};
const done: JourneyAnswer = { __typename: "JourneyDone", result: { card: "printed" } };

function payload(answer: JourneyAnswer | null, findings: JourneyFinding[] = []): JourneyPayload {
  return { journey: "journey-1", answer, findings };
}

function finding(elementKey: string | null, code = "required"): JourneyFinding {
  return {
    code,
    message: "is required",
    field: null,
    elementKey,
    position: null,
    authorMessage: null,
  };
}

/** A machine started and showing the name screen. */
async function onNameScreen(sets?: readonly string[]) {
  const fake = fakeTransport();
  const machine = createJourneyMachine({
    transport: fake.transport,
    ...(sets ? { sets } : {}),
  });
  void machine.start({ path: "patron_registration", scope });
  await fake.answer(payload(nameScreen));
  return { fake, machine };
}

function record(machine: JourneyMachine): JourneySnapshot[] {
  const seen: JourneySnapshot[] = [];
  machine.subscribe(() => seen.push(machine.getSnapshot()));
  return seen;
}

describe("the core entry point", () => {
  it("exports JourneyError and the built-in transport, and no state machine", () => {
    expect(core.JourneyError).toBe(JourneyError);
    expect(Object.keys(core).sort()).toEqual(["JourneyError", "graphqlTransport"]);
  });

  it("builds a JourneyError carrying its kind", () => {
    const error = new JourneyError("refused", "no such Journey");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("JourneyError");
    expect(error.kind).toBe("refused");
    expect(error.message).toBe("no such Journey");
  });
});

describe("the sets a request names", () => {
  it("names riddler.screens/2 first, then the host's sets once each", () => {
    expect(supportsFor()).toEqual(["riddler.screens/2"]);
    expect(
      supportsFor(["library.onboarding/1", "riddler.screens/2", "library.onboarding/1"]),
    ).toEqual(["riddler.screens/2", "library.onboarding/1"]);
  });

  it("hands every operation the sets the machine is built with", async () => {
    const { fake, machine } = await onNameScreen(["library.onboarding/1"]);
    void machine.submit("next", {});
    await fake.answer(payload(pinScreen));
    void machine.read();
    await fake.answer(pinScreen);
    void machine.resume("journey-1");
    await fake.answer(nameScreen);
    void machine.back();
    await fake.answer(payload(pinScreen));
    expect(fake.calls.map((call) => call.operation)).toEqual([
      "start",
      "submit",
      "read",
      "read",
      "back",
    ]);
    for (const call of fake.calls) {
      expect(call.request.supports).toEqual(["riddler.screens/2", "library.onboarding/1"]);
    }
  });

  // The evidence here is the gate's typecheck stage, which compiles this
  // file: each `@ts-expect-error` below fails `tsc` if its request compiles.
  it("does not type a request without supports", () => {
    const transport = fakeTransport().transport;
    // @ts-expect-error a start without supports does not compile
    void transport.start({ path: "patron_registration", scope });
    // @ts-expect-error a read without supports does not compile
    void transport.read({ journey: "journey-1" });
    // @ts-expect-error a submit without supports does not compile
    void transport.submit({ journey: "journey-1", screen: "s", outcome: "o", responses: {} });
    // @ts-expect-error a back without supports does not compile
    void transport.back({ journey: "journey-1", screen: "s" });
    const draft: NonNullable<JourneyTransport["draft"]> = () => Promise.resolve(done);
    // @ts-expect-error a draft without supports does not compile
    void draft({ journey: "journey-1", draft: {} });
  });
});

describe("the statuses", () => {
  it("starts idle, loads, and shows a screen, waiting and done", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    expect(machine.getSnapshot().status).toBe("idle");

    void machine.start({ path: "patron_registration", scope });
    expect(machine.getSnapshot()).toMatchObject({ status: "loading", pending: true });
    expect(fake.calls[0]?.request).toEqual({
      path: "patron_registration",
      scope,
      supports: ["riddler.screens/2"],
    });

    await fake.answer(payload(nameScreen));
    expect(machine.getSnapshot()).toMatchObject({
      status: "screen",
      journey: "journey-1",
      answer: nameScreen,
      pending: false,
      error: null,
    });

    void machine.submit("next", { given_name: "Ada", family_name: "Byron" });
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", pending: true });
    expect(fake.calls[1]?.request).toEqual({
      journey: "journey-1",
      screen: "patron_name",
      outcome: "next",
      responses: { given_name: "Ada", family_name: "Byron" },
      supports: ["riddler.screens/2"],
    });

    await fake.answer(payload(waiting));
    expect(machine.getSnapshot()).toMatchObject({ status: "waiting", answer: waiting });

    void machine.read();
    expect(fake.calls[2]?.request).toEqual({
      journey: "journey-1",
      supports: ["riddler.screens/2"],
    });
    await fake.answer(done);
    expect(machine.getSnapshot()).toMatchObject({ status: "done", answer: done });
  });

  it("resumes a Journey by its id", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    void machine.resume("journey-7");
    expect(machine.getSnapshot()).toMatchObject({ status: "loading", journey: "journey-7" });
    await fake.answer(pinScreen);
    expect(machine.getSnapshot()).toMatchObject({
      status: "screen",
      journey: "journey-7",
      answer: pinScreen,
    });
  });

  it("is refused on the one refusal, and keeps no answer", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.read();
    const refusal = new JourneyError("refused", "refused");
    await fake.fail(refusal);
    expect(machine.getSnapshot()).toMatchObject({
      status: "refused",
      answer: null,
      error: refusal,
      pending: false,
    });
  });

  it("fails on any other JourneyError", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    void machine.start({ path: "patron_registration", scope });
    const error = new JourneyError("invalid_scope", "invalid scope");
    await fake.fail(error);
    expect(machine.getSnapshot()).toMatchObject({ status: "failed", error });
  });

  it("fails on a rejection that is not a JourneyError, and copies nothing from it", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    void machine.start({ path: "patron_registration", scope });
    await fake.fail(new Error("request body: Ada"));
    const { status, error } = machine.getSnapshot();
    expect(status).toBe("failed");
    expect(error).toBeInstanceOf(JourneyError);
    expect(error?.kind).toBe("transport");
    expect(error?.message).not.toContain("Ada");
    expect(JSON.stringify(machine.getSnapshot())).not.toContain("Ada");
  });

  it("fails when a transport throws instead of rejecting", async () => {
    const transport = {
      start: () => {
        throw new JourneyError("transport", "offline");
      },
    } as unknown as JourneyTransport;
    const machine = createJourneyMachine({ transport });
    await machine.start({ path: "patron_registration", scope });
    expect(machine.getSnapshot()).toMatchObject({ status: "failed" });
    expect(machine.getSnapshot().error?.message).toBe("offline");
  });

  it("fails, and never throws, on an answer or a payload it cannot read", async () => {
    for (const bad of [null, "screen", { __typename: "JourneyElsewhere" }]) {
      const fake = fakeTransport();
      const machine = createJourneyMachine({ transport: fake.transport });
      void machine.resume("journey-1");
      await fake.answer(bad);
      expect(machine.getSnapshot()).toMatchObject({ status: "failed", answer: null });
      expect(machine.getSnapshot().error?.kind).toBe("transport");
    }
    for (const bad of [null, { journey: "journey-1" }, { findings: [] }, payload(null)]) {
      const fake = fakeTransport();
      const machine = createJourneyMachine({ transport: fake.transport });
      void machine.start({ path: "patron_registration", scope });
      await fake.answer(bad);
      expect(machine.getSnapshot()).toMatchObject({ status: "failed", answer: null });
    }
  });

  it("fails on findings with no screen to keep them on", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    void machine.start({ path: "patron_registration", scope });
    const why = finding(null, "path_closed");
    await fake.answer(payload(null, [why]));
    expect(machine.getSnapshot()).toMatchObject({
      status: "failed",
      answer: null,
      findings: [why],
      screenFindings: [why],
    });
  });
});

describe("a submit or a back that fails in transit", () => {
  it("keeps the drawn screen on a submit, with the error beside it, and lets it be sent again", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", { given_name: "Ada" });
    const offline = new JourneyError("transport", "the request failed before an answer arrived");
    await fake.fail(offline);
    expect(machine.getSnapshot()).toMatchObject({
      status: "screen",
      journey: "journey-1",
      answer: nameScreen,
      pending: false,
      error: offline,
    });
    void machine.submit("next", { given_name: "Ada" });
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls[2]?.operation).toBe("submit");
    await fake.answer(payload(pinScreen));
    expect(machine.getSnapshot()).toMatchObject({
      status: "screen",
      answer: pinScreen,
      error: null,
    });
  });

  it("keeps the drawn screen and its findings on a back", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", {});
    const why = finding("given_name");
    await fake.answer(payload(null, [why]));
    void machine.back();
    const offline = new JourneyError("transport", "the server answered HTTP status 503");
    await fake.fail(offline);
    expect(machine.getSnapshot()).toMatchObject({
      status: "screen",
      answer: nameScreen,
      findings: [why],
      pending: false,
      error: offline,
    });
  });

  it("clears the kept error when the next submit is answered with findings", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", {});
    await fake.fail(new JourneyError("transport", "offline"));
    void machine.submit("next", {});
    await fake.answer(payload(null, [finding("given_name")]));
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", error: null });
  });

  it("keeps the screen on a rejection that is not a JourneyError, and copies nothing from it", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", { given_name: "Ada" });
    await fake.fail(new Error("request body: Ada"));
    const { status, answer, error } = machine.getSnapshot();
    expect(status).toBe("screen");
    expect(answer).toBe(nameScreen);
    expect(error?.kind).toBe("transport");
    expect(error?.message).not.toContain("Ada");
    expect(JSON.stringify(machine.getSnapshot())).not.toContain("Ada");
  });

  it("still ends the screen on a refusal and on any kind that is not transport", async () => {
    for (const kind of ["refused", "invalid_scope", "draft_not_supported"] as const) {
      const { fake, machine } = await onNameScreen();
      void machine.submit("next", {});
      await fake.fail(new JourneyError(kind, kind));
      expect(machine.getSnapshot()).toMatchObject({
        status: kind === "refused" ? "refused" : "failed",
        answer: null,
      });
    }
  });

  it("still fails a start, a resume and a read that fail in transit", async () => {
    const offline = () => new JourneyError("transport", "offline");
    const started = fakeTransport();
    const a = createJourneyMachine({ transport: started.transport });
    void a.start({ path: "patron_registration", scope });
    await started.fail(offline());
    expect(a.getSnapshot()).toMatchObject({ status: "failed", answer: null });

    const { fake, machine } = await onNameScreen();
    void machine.read();
    await fake.fail(offline());
    expect(machine.getSnapshot()).toMatchObject({ status: "failed", answer: null });
  });
});

describe("findings", () => {
  it("keep the screen on a submit, held by elementKey, the rest kept for the screen", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", {});
    const onGiven = finding("given_name");
    const onFamily = finding("family_name");
    const onFamilyAgain = finding("family_name", "too_long");
    const unkeyed = finding(null, "closed");
    const elsewhere = finding("not_on_this_screen");
    const all = [onGiven, onFamily, unkeyed, onFamilyAgain, elsewhere];
    await fake.answer(payload(null, all));

    const snapshot = machine.getSnapshot();
    expect(snapshot.status).toBe("screen");
    expect(snapshot.answer).toBe(nameScreen);
    expect(snapshot.pending).toBe(false);
    expect(snapshot.findings).toEqual(all);
    expect(Object.fromEntries(snapshot.elementFindings)).toEqual({
      given_name: [onGiven],
      family_name: [onFamily, onFamilyAgain],
    });
    expect(snapshot.screenFindings).toEqual([unkeyed, elsewhere]);
  });

  it("keep the screen on a back", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.back();
    expect(fake.calls[1]?.request).toEqual({
      journey: "journey-1",
      screen: "patron_name",
      supports: ["riddler.screens/2"],
    });
    const why = finding(null, "back_closed");
    await fake.answer(payload(null, [why]));
    expect(machine.getSnapshot()).toMatchObject({
      status: "screen",
      answer: nameScreen,
      screenFindings: [why],
    });
  });

  it("are cleared by the next answer", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", {});
    await fake.answer(payload(null, [finding("given_name")]));
    void machine.submit("next", { given_name: "Ada" });
    await fake.answer(payload(pinScreen));
    const snapshot = machine.getSnapshot();
    expect(snapshot.answer).toBe(pinScreen);
    expect(snapshot.findings).toEqual([]);
    expect(snapshot.elementFindings.size).toBe(0);
    expect(snapshot.screenFindings).toEqual([]);
  });

  it("find an element at any depth of a group or a row", () => {
    expect([...elementKeys(nameScreen.elements)].sort()).toEqual([
      "family_name",
      "given_name",
      "name_card",
      "name_next",
      "name_row",
    ]);
  });
});

describe("one move at a time", () => {
  it("ignores a second submit while one is in flight", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", { given_name: "Ada" });
    void machine.submit("next", { given_name: "Ada" });
    void machine.back();
    void machine.read();
    expect(fake.calls.map((call) => call.operation)).toEqual(["start", "submit"]);
    await fake.answer(payload(pinScreen));
    expect(machine.getSnapshot().answer).toBe(pinScreen);
  });

  it("ignores a submit and a back with no screen drawn", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    await machine.submit("next", {});
    await machine.back();
    await machine.read();
    void machine.resume("journey-1");
    await fake.answer(waiting);
    await machine.submit("next", {});
    await machine.back();
    expect(fake.calls.map((call) => call.operation)).toEqual(["read"]);
  });

  it("offers back only where moves.back is true", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", {});
    await fake.answer(payload(pinScreen));
    await machine.back();
    expect(fake.calls.map((call) => call.operation)).toEqual(["start", "submit"]);
  });

  it("lets a later start win over a call still in flight", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    void machine.resume("journey-old");
    const stale = fake.calls[0];
    void machine.start({ path: "patron_registration", scope });
    await fake.answer(payload(nameScreen));
    stale?.resolve(done);
    stale?.reject(new JourneyError("refused", "refused"));
    await flush();
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", journey: "journey-1" });
  });
});

describe("what the host is never handed", () => {
  it("keeps the drawn screen when findings come with an answer", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.submit("next", {});
    const why = finding("given_name");
    await fake.answer(payload(pinScreen, [why]));
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", answer: nameScreen });
    expect(machine.getSnapshot().elementFindings.get("given_name")).toEqual([why]);
  });

  it("fails, and never throws, on a finding it cannot read", async () => {
    const { fake, machine } = await onNameScreen();
    const submitted = machine.submit("next", {});
    await fake.answer(payload(null, [null as unknown as JourneyFinding]));
    await expect(submitted).resolves.toBeUndefined();
    expect(machine.getSnapshot()).toMatchObject({ status: "failed", pending: false });
  });

  it("does not throw on a submit or a back of a screen with no key", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    void machine.resume("journey-1");
    await fake.answer({ ...nameScreen, screen: null });
    await expect(machine.submit("next", {})).resolves.toBeUndefined();
    await expect(machine.back()).resolves.toBeUndefined();
    expect(fake.calls.map((call) => call.operation)).toEqual(["read"]);
  });

  it("is not stopped by a listener that throws", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    machine.subscribe(() => {
      throw new Error("the host's listener");
    });
    const seen = record(machine);
    void machine.start({ path: "patron_registration", scope });
    await fake.answer(payload(nameScreen));
    expect(seen.map((snapshot) => snapshot.status)).toEqual(["loading", "screen"]);
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", pending: false });
  });

  it("knows the one refusal from another copy of the package", async () => {
    const { fake, machine } = await onNameScreen();
    void machine.read();
    const refusal = Object.assign(new Error("refused"), { name: "JourneyError", kind: "refused" });
    await fake.fail(refusal);
    expect(machine.getSnapshot()).toMatchObject({ status: "refused", error: refusal });
  });
});

describe("the fallback seam", () => {
  it("refuses a submit of a blocked screen before the transport, and keeps back", async () => {
    const fake = fakeTransport();
    const seen: string[] = [];
    const machine = createJourneyMachine({
      transport: fake.transport,
      blocked: (screen) => {
        seen.push(screen.screen.key);
        return true;
      },
    });
    void machine.start({ path: "patron_registration", scope });
    await fake.answer(payload(nameScreen));
    await machine.submit("next", {});
    expect(seen).toEqual(["patron_name"]);
    void machine.back();
    expect(fake.calls.map((call) => call.operation)).toEqual(["start", "back"]);
  });
});

describe("subscribe and getSnapshot", () => {
  it("answer the same snapshot until the state changes, and a new one after", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    const before = machine.getSnapshot();
    expect(machine.getSnapshot()).toBe(before);
    const seen = record(machine);
    void machine.start({ path: "patron_registration", scope });
    await fake.answer(payload(nameScreen));
    expect(seen.map((snapshot) => snapshot.status)).toEqual(["loading", "screen"]);
    expect(machine.getSnapshot()).toBe(seen[1]);
    expect(machine.getSnapshot()).not.toBe(before);
    expect(Object.isFrozen(machine.getSnapshot())).toBe(true);
  });

  it("stop calling a listener once it unsubscribes", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport });
    let calls = 0;
    const stop = machine.subscribe(() => {
      calls += 1;
    });
    void machine.start({ path: "patron_registration", scope });
    stop();
    await fake.answer(payload(nameScreen));
    expect(calls).toBe(1);
  });
});

describe("responses", () => {
  it("are handed to the transport and never kept in a snapshot", async () => {
    const { fake, machine } = await onNameScreen();
    const seen = record(machine);
    const sentinel = "pin-sentinel-4417";
    void machine.submit("next", { library_pin: sentinel });
    expect(fake.calls[1]?.request.responses).toEqual({ library_pin: sentinel });
    await fake.answer(payload(null, [finding("library_pin")]));
    void machine.submit("next", { library_pin: sentinel });
    await fake.answer(payload(pinScreen));
    for (const snapshot of [...seen, machine.getSnapshot()]) {
      expect(JSON.stringify(snapshot)).not.toContain(sentinel);
      expect(JSON.stringify([...snapshot.elementFindings])).not.toContain(sentinel);
    }
  });
});

describe("no timer, no fetch, no DOM", () => {
  it("is written without any in the machine and the seam", () => {
    for (const file of ["../src/core/journey.ts", "../src/core/transport.ts"]) {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
      expect(source).not.toMatch(
        /\b(setTimeout|setInterval|requestAnimationFrame|fetch|window|document)\s*[(.]/,
      );
    }
  });
});
