// The secret rule (ADR-0001, Decision 11): a secret question's response is
// handed to a submit and through to the transport, and is kept nowhere after.
//
// A sentinel PIN is typed into patron registration's `library_pin` and walked
// through every path a response travels in the core: a submit answered with
// findings, a submit taken, a submit that fails in transit in each way the
// built-in transport knows, a submit refused because one is in flight, a
// submit refused because the screen is blocked, a back that fails and one
// that is answered, a refusal, and a waiting answer whose poll fails. After
// each, every snapshot the machine published, every error it kept and every
// value it settled with is searched for the sentinel, and every console
// method is watched: the core logs nothing.
//
// The answers are the recorded registration fixtures under
// test/fixtures/journeys/, read unchanged; where a path needs an answer no
// fixture holds (a back offered, a waiting answer to a submit), it is built
// here from a recorded one.
//
// Sabotage: keeping `responses` on the snapshot in the machine's `submit`
// (passing them in the patch `call` sets) turns "is handed to the transport
// in a submit and kept nowhere after, on every path" red.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { JourneyAnswer } from "../src/core/envelope.js";
import { graphqlTransport } from "../src/core/graphql-transport.js";
import { isAnswer, isPayload } from "../src/core/guards.js";
import { createJourneyMachine, type JourneyMachine } from "../src/core/journey.js";
import type { PollScheduler } from "../src/core/scheduler.js";
import { JourneyError, type JourneyTransport } from "../src/core/transport.js";

const secret = "library-pin-sentinel-7316";
const url = "https://library.example.com/api/graphql";
const fixturesDir = new URL("fixtures/journeys/", import.meta.url);

/** The root field's value of a recorded fixture. */
function recorded(file: string): Record<string, unknown> {
  const text = readFileSync(fileURLToPath(new URL(file, fixturesDir)), "utf8");
  const { data } = JSON.parse(text) as { data: Record<string, Record<string, unknown>> };
  const value = Object.values(data)[0];
  if (value === undefined) throw new Error(`${file} holds no root field`);
  return value;
}

const start = recorded("registration-start.json");
const refused = recorded("registration-details-refused.json");
const cardChoice = recorded("registration-card-choice.json");
const waiting = recorded("onboarding-waiting.json");
const done = recorded("onboarding-waiting-done.json");

/** The card screen as recorded, with Back offered: no registration fixture offers it. */
const cardChoiceWithBack = {
  ...cardChoice,
  answer: {
    ...(cardChoice.answer as Record<string, unknown>),
    moves: { outcomes: ["registration_submitted"], back: true },
  },
};

/** Every riddler type: the registry of a host that draws them all. */
const draws = [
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

/** What the patron typed on the details screen, the PIN among it. */
const details = {
  first_name: "Rosa",
  email: "rosa@example.com",
  city: "Riverbend",
  postal_code: "RB4 2LT",
  age: 34,
  birth_date: "1991-04-02",
  library_pin: secret,
};

/**
 * Everything reachable from `value`, as text: every own key, string and
 * symbol, enumerable or not; every Map's keys and values; every Set's
 * members; and an Error's message, name, stack and string form.
 */
function everything(value: unknown, seen: Set<unknown> = new Set()): string {
  if (typeof value === "string") return value;
  if (typeof value === "function") return "";
  if (typeof value !== "object" || value === null) return String(value);
  if (seen.has(value)) return "";
  seen.add(value);
  const parts: string[] = [];
  if (value instanceof Error) {
    parts.push(value.name, value.message, String(value.stack), String(value));
  }
  if (value instanceof Map) {
    for (const [key, held] of value) parts.push(everything(key, seen), everything(held, seen));
  }
  if (value instanceof Set) {
    for (const member of value) parts.push(everything(member, seen));
  }
  for (const key of Reflect.ownKeys(value)) {
    parts.push(String(key));
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (property && "value" in property) parts.push(everything(property.value, seen));
  }
  return parts.join("\n");
}

type Reply =
  | { status?: number; body?: unknown; json?: () => Promise<unknown> }
  | Error
  | ((sent: Sent) => Reply);

interface Sent {
  query: string;
  variables: Record<string, unknown>;
  body: string;
}

/** A fetch answering each request with the next reply; it records what was sent. */
function scriptedFetch() {
  const replies: Reply[] = [];
  const sent: Sent[] = [];
  const fetch = async (_to: string, init: { body: string }) => {
    const { query, variables } = JSON.parse(init.body);
    const request = { query, variables, body: init.body };
    sent.push(request);
    let reply = replies.shift();
    if (reply === undefined) throw new Error("no reply scripted");
    if (typeof reply === "function") reply = reply(request);
    if (reply instanceof Error) throw reply;
    const { status = 200, body, json } = reply as Exclude<Reply, Error | ((sent: Sent) => Reply)>;
    return { ok: status >= 200 && status < 300, status, json: json ?? (async () => body) };
  };
  return { fetch, sent, reply: (...next: Reply[]) => replies.push(...next) };
}

/** A GraphQL error answer to `field` echoing the secret in every place a server could. */
function echoed(field: string, code: string | null) {
  return {
    data: { [field]: null },
    errors: [
      {
        message: `rejected ${secret}`,
        path: [field],
        ...(code === null ? {} : { extensions: { code, value: secret } }),
      },
    ],
  };
}

/** A scheduler whose tasks run only when the test says so. */
function handScheduler() {
  const tasks: (() => void)[] = [];
  const scheduler: PollScheduler = {
    schedule(task) {
      tasks.push(task);
      return () => {
        const at = tasks.indexOf(task);
        if (at >= 0) tasks.splice(at, 1);
      };
    },
  };
  return { scheduler, run: () => tasks.shift()?.() };
}

/** Every snapshot `machine` publishes, the current one first. */
function watch(machine: JourneyMachine) {
  const seen = [machine.getSnapshot()];
  machine.subscribe(() => seen.push(machine.getSnapshot()));
  return seen;
}

let consoleCalls: [string, MockInstance][] = [];

beforeEach(() => {
  const methods = Object.keys(console).filter(
    (name) => typeof (console as unknown as Record<string, unknown>)[name] === "function",
  ) as (keyof Console)[];
  consoleCalls = methods.map((name) => [
    name,
    vi.spyOn(console, name as "log").mockImplementation(() => {}),
  ]);
});

afterEach(() => {
  const called = consoleCalls.filter(([, spy]) => spy.mock.calls.length > 0);
  vi.restoreAllMocks();
  expect(called.map(([name]) => name)).toEqual([]);
});

describe("a secret question's response", () => {
  it("is handed to the transport in a submit and kept nowhere after, on every path", async () => {
    const { fetch, sent, reply } = scriptedFetch();
    const { scheduler } = handScheduler();
    const machine = createJourneyMachine({
      transport: graphqlTransport({ url, fetch }),
      draws,
      polling: { scheduler },
    });
    const seen = watch(machine);
    const settled: unknown[] = [];
    const errors = () => seen.map((snapshot) => snapshot.error);

    reply({ body: { data: { startJourney: start } } });
    settled.push(await machine.start({ path: "patron_registration", scope: start.scope as never }));
    expect(machine.getSnapshot().status).toBe("screen");

    // A submit answered with a finding: the screen is kept, with the finding.
    reply({ body: { data: { submitJourney: refused } } });
    settled.push(await machine.submit("details_submitted", { ...details }));
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", error: null });
    expect(machine.getSnapshot().findings).toHaveLength(1);

    // A submit that fails in transit, in each way the built-in transport knows:
    // the screen is kept with the error, the server echoing the PIN in each.
    const failures: Reply[] = [
      new Error(`could not send ${secret}`),
      { status: 503, body: echoed("submitJourney", "ELSE") },
      { body: echoed("submitJourney", "SOMETHING_ELSE") },
      { body: echoed("submitJourney", null) },
      { body: { data: { submitJourney: null }, echo: secret } },
      {
        json: async () => {
          throw new SyntaxError(`Unexpected token in ${secret}`);
        },
      },
    ];
    for (const failure of failures) {
      reply(failure);
      settled.push(await machine.submit("details_submitted", { ...details }));
      expect(machine.getSnapshot()).toMatchObject({ status: "screen", pending: false });
      expect(machine.getSnapshot().error?.kind).toBe("transport");
    }

    // A submit refused because one is in flight: it reaches nothing.
    reply({ body: { data: { submitJourney: cardChoiceWithBack } } });
    const first = machine.submit("details_submitted", { ...details });
    const second = machine.submit("details_submitted", { ...details, library_pin: `${secret}-2` });
    settled.push(await first, await second);
    expect(machine.getSnapshot().answer).toMatchObject({ screen: { key: "card_choice" } });

    // A back that fails in transit, and one that is answered.
    reply({ body: echoed("goBack", "ELSE") });
    settled.push(await machine.back());
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", pending: false });
    reply({ body: { data: { goBack: start } } });
    settled.push(await machine.back());
    expect(machine.getSnapshot().answer).toMatchObject({ screen: { key: "patron_details" } });

    // A submit answered with a waiting answer, whose poll fails, then is done.
    const { scheduler: polls, run } = handScheduler();
    const waitingMachine = createJourneyMachine({
      transport: graphqlTransport({ url, fetch }),
      draws,
      polling: { scheduler: polls },
    });
    const waitingSeen = watch(waitingMachine);
    reply({ body: { data: { startJourney: start } } });
    settled.push(await waitingMachine.start({ path: "patron_registration", scope: {} as never }));
    reply({
      body: { data: { submitJourney: { journey: start.journey, answer: waiting, findings: [] } } },
    });
    settled.push(await waitingMachine.submit("details_submitted", { ...details }));
    expect(waitingMachine.getSnapshot().status).toBe("waiting");
    reply({ body: echoed("journey", "ELSE") });
    run();
    settled.push(await new Promise((resolve) => setTimeout(resolve, 0)));
    expect(waitingMachine.getSnapshot()).toMatchObject({ status: "waiting" });
    expect(waitingMachine.getSnapshot().error?.kind).toBe("transport");
    reply({ body: { data: { journey: done } } });
    run();
    settled.push(await new Promise((resolve) => setTimeout(resolve, 0)));
    expect(waitingMachine.getSnapshot().status).toBe("done");

    // Last, a submit answered with the one refusal, the server echoing the PIN.
    reply({ body: echoed("submitJourney", "NO_SUCH_JOURNEY") });
    settled.push(await machine.submit("details_submitted", { ...details }));
    expect(machine.getSnapshot().status).toBe("refused");

    // The PIN left the device in each submit's responses and in nothing else.
    const submits = sent.filter((request) => request.query.includes("submitJourney"));
    expect(submits.length).toBeGreaterThan(0);
    for (const request of submits) {
      expect(request.variables.responses).toMatchObject({ library_pin: secret });
    }
    for (const request of sent.filter((r) => !r.query.includes("submitJourney"))) {
      expect(request.body).not.toContain(secret);
    }
    expect(sent.some((request) => request.body.includes(`${secret}-2`))).toBe(false);

    // Nothing the machines published, kept or settled with holds it.
    expect(errors().some((error) => error !== null)).toBe(true);
    expect(everything(seen)).not.toContain(secret);
    expect(everything(waitingSeen)).not.toContain(secret);
    expect(everything(settled)).not.toContain(secret);
    expect(settled.every((value) => value === undefined)).toBe(true);
  });

  it("is never sent from a blocked screen, and kept nowhere", async () => {
    const { fetch, sent, reply } = scriptedFetch();
    const machine = createJourneyMachine({
      transport: graphqlTransport({ url, fetch }),
      draws: draws.filter((type) => type !== "image"),
    });
    const seen = watch(machine);
    reply({ body: { data: { startJourney: start } } });
    await machine.start({ path: "patron_registration", scope: {} as never });
    expect(machine.getSnapshot().blocked).toBe(true);

    await expect(machine.submit("details_submitted", { ...details })).resolves.toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(everything(seen)).not.toContain(secret);
  });

  describe("on a host's adapter that rejects with the request", () => {
    /** An adapter holding every submit until the test settles it. */
    function adapter() {
      const pending: { reject(reason: unknown): void }[] = [];
      const transport: JourneyTransport = {
        start: async () => start as never,
        read: async () => (start as { answer: JourneyAnswer }).answer,
        submit: () => new Promise((_resolve, reject) => pending.push({ reject })),
        back: async () => start as never,
      };
      return { transport, pending };
    }

    function carrying(kind: string): JourneyError {
      const error = new JourneyError(kind, "the adapter could not reach the server");
      Object.assign(error, { request: { responses: { ...details } } });
      (error as { cause?: unknown }).cause = new Error(`body: ${secret}`);
      return error;
    }

    const rejections: [string, () => unknown, string][] = [
      ["a JourneyError carrying the request in its fields", () => carrying("transport"), "screen"],
      ["a refusal carrying the request in its fields", () => carrying("refused"), "refused"],
      ["an Error naming the response", () => new Error(`sent ${secret}`), "screen"],
      ["a string naming the response", () => `sent ${secret}`, "screen"],
      [
        "another copy's JourneyError carrying the request",
        () => ({
          name: "JourneyError",
          kind: "transport",
          message: "the adapter could not reach the server",
          responses: { ...details },
        }),
        "screen",
      ],
    ];

    for (const [name, reason, status] of rejections) {
      it(`keeps an error of its own on ${name}`, async () => {
        const { transport, pending } = adapter();
        const machine = createJourneyMachine({ transport, draws });
        const seen = watch(machine);
        await machine.start({ path: "patron_registration", scope: {} as never });
        const submitted = machine.submit("details_submitted", { ...details });
        pending[0]?.reject(reason());
        await expect(submitted).resolves.toBeUndefined();
        const { error } = machine.getSnapshot();
        expect(machine.getSnapshot().status).toBe(status);
        expect(error).toBeInstanceOf(JourneyError);
        expect(error).not.toHaveProperty("cause");
        expect(everything(seen)).not.toContain(secret);
      });
    }

    it("keeps the kind and the message of a JourneyError, and nothing else", async () => {
      const { transport, pending } = adapter();
      const machine = createJourneyMachine({ transport, draws });
      await machine.start({ path: "patron_registration", scope: {} as never });
      const submitted = machine.submit("details_submitted", { ...details });
      pending[0]?.reject(carrying("transport"));
      await submitted;
      const { error } = machine.getSnapshot();
      expect(error?.kind).toBe("transport");
      expect(error?.message).toBe("the adapter could not reach the server");
      expect(Object.keys(error ?? {}).sort()).toEqual(["kind", "name"]);
    });

    it("keeps a fixed message for another copy's error whose message is not a string", async () => {
      const { transport, pending } = adapter();
      const machine = createJourneyMachine({ transport, draws });
      await machine.start({ path: "patron_registration", scope: {} as never });
      const submitted = machine.submit("details_submitted", { ...details });
      pending[0]?.reject({ name: "JourneyError", kind: "transport", message: { secret } });
      await submitted;
      const { error } = machine.getSnapshot();
      expect(error?.kind).toBe("transport");
      expect(error?.message).toBe("the transport rejected with an error whose message is not text");
    });
  });
});

describe("a presented secret question", () => {
  const pin = { type: "secret_question", key: "library_pin", label: "PIN", held: true };
  const screen = (elements: unknown[]) => ({
    __typename: "JourneyScreen",
    screen: { key: "patron_details", title: null },
    elements,
    moves: { outcomes: ["details_submitted"], back: false },
    progress: null,
    hash: null,
  });
  const withValue = { ...pin, value: secret };
  const placements: [string, unknown[]][] = [
    ["on the screen's own list", [withValue]],
    ["in a group", [{ type: "group", key: "pin_card", elements: [withValue] }]],
    [
      "in a row in a group",
      [
        {
          type: "group",
          key: "pin_card",
          elements: [{ type: "row", key: "pin_row", elements: [withValue] }],
        },
      ],
    ],
    ["in a group the client does not draw", [{ type: "group", key: "g", elements: [withValue] }]],
  ];

  it("draws with held and no value", async () => {
    const answer = screen([pin]);
    expect(isAnswer(answer)).toBe(true);
    const machine = createJourneyMachine({
      transport: { read: async () => answer } as unknown as JourneyTransport,
      draws,
    });
    await machine.resume("journey-1");
    expect(machine.getSnapshot()).toMatchObject({ status: "screen", answer });
  });

  for (const [where, elements] of placements) {
    it(`carrying a value ${where} fails the guards and the Journey, and is never drawn`, async () => {
      const answer = screen(elements);
      expect(isAnswer(answer)).toBe(false);
      expect(isPayload({ journey: "journey-1", answer, findings: [] })).toBe(false);
      const machine = createJourneyMachine({
        transport: { read: async () => answer } as unknown as JourneyTransport,
        draws: where.includes("does not draw") ? draws.filter((t) => t !== "group") : draws,
      });
      const seen = watch(machine);
      await machine.resume("journey-1");
      expect(machine.getSnapshot()).toMatchObject({ status: "failed", answer: null });
      expect(machine.getSnapshot().error?.message).toBe(
        "the screen answer holds a secret question carrying a value",
      );
      expect(everything(seen)).not.toContain(secret);
    });
  }

  it("carrying a value fails a start and a submit answered with it", async () => {
    const payload = { journey: "journey-1", answer: screen([withValue]), findings: [] };
    const transport = {
      start: async () => payload,
      submit: async () => payload,
      read: async () => screen([pin]),
    } as unknown as JourneyTransport;
    const started = createJourneyMachine({ transport, draws });
    const startSeen = watch(started);
    await started.start({ path: "patron_registration", scope: {} as never });
    expect(started.getSnapshot()).toMatchObject({ status: "failed", answer: null });

    const submitting = createJourneyMachine({ transport, draws });
    const submitSeen = watch(submitting);
    await submitting.resume("journey-1");
    await submitting.submit("details_submitted", {});
    expect(submitting.getSnapshot()).toMatchObject({ status: "failed", answer: null });
    expect(everything([startSeen, submitSeen])).not.toContain(secret);
  });
});

describe("the package", () => {
  /** Every source file under `dir`. */
  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? sources(path) : [path];
    });
  }

  it("names no console anywhere it ships", () => {
    const files = sources(fileURLToPath(new URL("../src/", import.meta.url)));
    expect(files.length).toBeGreaterThan(0);
    const naming = files.filter((file) => /\bconsole\b/.test(readFileSync(file, "utf8")));
    expect(naming).toEqual([]);
  });
});
