// The draft (ADR-0001, Decisions 11 and 12): the drawn screen re-presented
// against what the visitor has typed but not sent.
//
// It is off unless the host passes `drafts: true`; it asks `journey` with the
// draft and draws the answer in place of the drawn screen, stepping nothing;
// the response of every secret question on the drawn screen is left out
// before the transport is called; one draft is in flight at a time and the
// latest wins; a move made while a draft is in flight wins over its answer;
// and a Journey that answers `DRAFT_NOT_SUPPORTED` has drafts turned off,
// with nothing shown to the visitor.
//
// The answers are the recorded registration fixtures under
// test/fixtures/journeys/, read unchanged; the card screen's draft answer is
// the one recorded, and an answer no fixture holds is built here from a
// recorded one.
//
// Sabotage: sending the responses whole - `draftOf` in the machine
// answering `responses` unchanged - turns "a sentinel secret typed on a drawn
// secret question is absent from every draft request body" red, through a
// host's transport and through the built-in one.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { JourneyAnswer, JourneyPayload } from "../src/core/envelope.js";
import { graphqlTransport } from "../src/core/graphql-transport.js";
import {
  createJourneyMachine,
  type JourneyMachine,
  type JourneyMachineOptions,
  withoutSecrets,
} from "../src/core/journey.js";
import { JourneyError, type JourneyTransport, type Responses } from "../src/core/transport.js";

const secret = "library-pin-sentinel-5208";
const typed = "given-name-sentinel-4402";
const url = "https://library.example.com/api/graphql";
const fixturesDir = new URL("fixtures/journeys/", import.meta.url);

/** The root field's value of a recorded fixture. */
function recorded<T = Record<string, unknown>>(file: string): T {
  const text = readFileSync(fileURLToPath(new URL(file, fixturesDir)), "utf8");
  const { data } = JSON.parse(text) as { data: Record<string, T> };
  const value = Object.values(data)[0];
  if (value === undefined) throw new Error(`${file} holds no root field`);
  return value;
}

/** The patron details screen: `library_pin` is a secret question on it. */
const details = recorded<JourneyPayload>("registration-start.json");
/** The card screen, and its draft answer choosing the family card. */
const card = recorded<JourneyPayload>("registration-card-choice.json");
const cardDraft = recorded<JourneyAnswer>("registration-card-choice-draft.json");
/** A finding on `birth_date`, the details screen kept. */
const refused = recorded<JourneyPayload>("registration-details-refused.json");
const journey = details.journey;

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

/** What the patron has typed on the details screen, the PIN among it. */
const typing = {
  first_name: typed,
  email: "rosa@example.com",
  city: "Riverbend",
  postal_code: "RB4 2LT",
  library_pin: secret,
};

type DraftRequest = Parameters<NonNullable<JourneyTransport["draft"]>>[0];

/** A promise and the two functions that settle it. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/**
 * A host's transport: `start` and `submit` answer the payloads queued for
 * them, and every draft is recorded, as the object handed and as the text a
 * request body would carry, and held until the test settles it.
 */
function hostTransport(first: JourneyPayload = details) {
  const drafts: { request: DraftRequest; body: string; settle: ReturnType<typeof deferred> }[] = [];
  const payloads: JourneyPayload[] = [];
  const moves: string[] = [];
  const transport: JourneyTransport = {
    start: async () => first,
    read: async () => first.answer as JourneyAnswer,
    submit: (request) => {
      moves.push(`submit ${request.screen}`);
      return Promise.resolve(payloads.shift() ?? first);
    },
    back: (request) => {
      moves.push(`back ${request.screen}`);
      return Promise.resolve(payloads.shift() ?? first);
    },
    draft: (request) => {
      const settle = deferred<unknown>();
      drafts.push({ request, body: JSON.stringify(request), settle });
      return settle.promise as Promise<JourneyAnswer>;
    },
  };
  return { transport, drafts, payloads, moves };
}

/** A machine over `transport`, drafts on unless `options` says otherwise, its Journey started. */
async function started(
  transport: JourneyTransport,
  options: Partial<JourneyMachineOptions> = {},
): Promise<JourneyMachine> {
  const machine = createJourneyMachine({ transport, draws, drafts: true, ...options });
  await machine.start({ path: "patron_registration", scope: { kind: "branch", id: "central" } });
  return machine;
}

/** Every snapshot `machine` publishes from now, the current one first. */
function watch(machine: JourneyMachine) {
  const seen = [machine.getSnapshot()];
  machine.subscribe(() => seen.push(machine.getSnapshot()));
  return seen;
}

/** Lets every settled promise's handlers run. */
const flushed = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The details screen with its elements replaced. */
function detailsWith(elements: unknown[]): JourneyPayload {
  return {
    ...details,
    answer: { ...(details.answer as object), elements } as JourneyAnswer,
  };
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

describe("a draft", () => {
  it("is off unless the host passes drafts true", async () => {
    for (const drafts of [undefined, false, "true", 1] as unknown[]) {
      const { transport, drafts: sent } = hostTransport();
      const machine = await started(transport, { drafts: drafts as boolean });
      const before = machine.getSnapshot();
      await machine.draft({ first_name: "Rosa" });
      expect(sent).toHaveLength(0);
      expect(machine.getSnapshot()).toBe(before);
    }
  });

  it("is not sent through a transport that has no draft", async () => {
    const { transport } = hostTransport();
    const { draft: _none, ...withoutDraft } = transport;
    const machine = await started(withoutDraft as JourneyTransport);
    const before = machine.getSnapshot();
    await expect(machine.draft({ first_name: "Rosa" })).resolves.toBeUndefined();
    expect(machine.getSnapshot()).toBe(before);
  });

  it("asks journey with the draft, draws the answer in place and steps nothing", async () => {
    const { transport, drafts, moves } = hostTransport(card);
    const machine = await started(transport, { sets: ["library.kinds/1"] });
    const before = machine.getSnapshot();
    const seen = watch(machine);

    const drafted = machine.draft({ card_type: "family" });
    expect(machine.getSnapshot().pending).toBe(false);
    expect(drafts.map((d) => d.request)).toEqual([
      {
        journey: card.journey,
        draft: { card_type: "family" },
        supports: ["riddler.screens/2", "library.kinds/1"],
      },
    ]);
    drafts[0]?.settle.resolve(cardDraft);
    await drafted;

    const after = machine.getSnapshot();
    expect(after).toMatchObject({
      status: "screen",
      journey: card.journey,
      answer: cardDraft,
      pending: false,
      blocked: false,
      error: null,
    });
    expect(after.answer).toMatchObject({ screen: { key: "card_choice" } });
    expect(JSON.stringify(after.answer)).toContain("family_notice");
    expect(JSON.stringify(before.answer)).not.toContain("family_notice");
    expect(moves).toEqual([]);
    // One snapshot for the re-present, and none while the draft was in flight.
    expect(seen).toHaveLength(2);
  });

  it("keeps nothing typed: no snapshot holds a response, the PIN or any other", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const seen = watch(machine);
    const drafted = machine.draft({ ...typing });
    drafts[0]?.settle.resolve(details.answer);
    await drafted;
    expect(seen.length).toBeGreaterThan(1);
    const text = JSON.stringify(seen.map((s) => ({ ...s, undrawn: [...s.undrawn] })));
    expect(text).not.toContain(secret);
    expect(text).not.toContain(typed);
  });

  it("places the last move's findings again on the screen drawn in place", async () => {
    const { transport, drafts, payloads } = hostTransport();
    const machine = await started(transport);
    payloads.push(refused);
    await machine.submit("details_submitted", {});
    expect(machine.getSnapshot().elementFindings.has("birth_date")).toBe(true);

    // The re-presented screen no longer holds `birth_date`: its finding is
    // the screen's own now.
    const elements = (details.answer as { elements: { key?: string }[] }).elements.filter(
      (element) => element.key !== "birth_date",
    );
    const drafted = machine.draft({ first_name: "Rosa" });
    drafts[0]?.settle.resolve(detailsWith(elements).answer);
    await drafted;
    const snapshot = machine.getSnapshot();
    expect(snapshot.findings).toEqual(refused.findings);
    expect(snapshot.elementFindings.size).toBe(0);
    expect(snapshot.screenFindings).toEqual(refused.findings);
  });

  it("marks the screen drawn in place blocked, or not, by its own elements", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const unknown = { type: "branch_map", key: "branch_map" };
    const elements = [...(details.answer as { elements: unknown[] }).elements, unknown];

    let drafted = machine.draft({});
    drafts[0]?.settle.resolve(detailsWith(elements).answer);
    await drafted;
    expect(machine.getSnapshot().blocked).toBe(true);
    expect([...machine.getSnapshot().undrawn]).toEqual([unknown]);

    drafted = machine.draft({});
    drafts[1]?.settle.resolve(details.answer);
    await drafted;
    expect(machine.getSnapshot()).toMatchObject({ blocked: false });
    expect(machine.getSnapshot().undrawn.size).toBe(0);
  });

  it("is ignored unless a screen is drawn and no move is in flight", async () => {
    const { transport, drafts } = hostTransport();
    const idle = createJourneyMachine({ transport, draws, drafts: true });
    await idle.draft({});
    expect(drafts).toHaveLength(0);

    const submitting = deferred<JourneyPayload>();
    const machine = await started({ ...transport, submit: () => submitting.promise });
    const moved = machine.submit("details_submitted", {});
    expect(machine.getSnapshot().pending).toBe(true);
    await machine.draft({});
    expect(drafts).toHaveLength(0);
    submitting.resolve({
      journey,
      answer: { __typename: "JourneyDone", result: null },
      findings: [],
    });
    await moved;
    expect(machine.getSnapshot().status).toBe("done");
    await machine.draft({});
    expect(drafts).toHaveLength(0);
  });
});

describe("a secret question's response", () => {
  it("a sentinel secret typed on a drawn secret question is absent from every draft request body", async () => {
    // Through a host's transport: every body it is handed.
    const host = hostTransport();
    const machine = await started(host.transport);
    const first = machine.draft({ ...typing });
    const second = machine.draft({ ...typing, first_name: "Rosa" });
    host.drafts[0]?.settle.resolve(details.answer);
    await flushed();
    host.drafts[1]?.settle.resolve(details.answer);
    await Promise.all([first, second]);
    expect(host.drafts).toHaveLength(2);
    for (const { request, body } of host.drafts) {
      expect(body).not.toContain(secret);
      expect(request.draft).not.toHaveProperty("library_pin");
    }
    expect(host.drafts[0]?.request.draft).toEqual({
      first_name: typed,
      email: "rosa@example.com",
      city: "Riverbend",
      postal_code: "RB4 2LT",
    });

    // Through the built-in transport: every request body that leaves.
    const bodies: string[] = [];
    const fetch = async (_to: string, init: { body: string }) => {
      bodies.push(init.body);
      const { query } = JSON.parse(init.body) as { query: string };
      const data = query.includes("startJourney")
        ? { startJourney: details }
        : { journey: details.answer };
      return { ok: true, status: 200, json: async () => ({ data }) };
    };
    const builtIn = await started(graphqlTransport({ url, fetch }));
    await builtIn.draft({ ...typing });
    await builtIn.draft({ ...typing, postal_code: "RB4 2LU" });
    const draftBodies = bodies.filter((body) => body.includes('"draft"'));
    expect(draftBodies).toHaveLength(2);
    for (const body of draftBodies) {
      expect(body).not.toContain(secret);
      expect(body).toContain(typed);
    }
  });

  const pin = { type: "secret_question", key: "library_pin", label: "PIN", held: false };
  const placements: [string, unknown[], string[]][] = [
    ["on the screen's own list", [pin], draws],
    ["in a group", [{ type: "group", key: "pin_card", elements: [pin] }], draws],
    [
      "in a row in a group",
      [
        {
          type: "group",
          key: "pin_card",
          elements: [{ type: "row", key: "pin_row", elements: [pin] }],
        },
      ],
      draws,
    ],
    [
      "in a group the client does not draw",
      [{ type: "group", key: "pin_card", elements: [pin] }],
      draws.filter((type) => type !== "group"),
    ],
    [
      "in an element of a type the client does not draw that holds elements",
      [{ type: "branch_panel", key: "panel", elements: [pin] }],
      draws,
    ],
  ];

  for (const [where, elements, drawn] of placements) {
    it(`is left out of a draft when the secret question is ${where}`, async () => {
      const { transport, drafts } = hostTransport(detailsWith(elements));
      const machine = await started(transport, { draws: drawn });
      const drafted = machine.draft({ library_pin: secret, first_name: "Rosa" });
      drafts[0]?.settle.resolve(detailsWith(elements).answer);
      await drafted;
      expect(drafts).toHaveLength(1);
      expect(drafts[0]?.request.draft).toEqual({ first_name: "Rosa" });
      expect(drafts[0]?.body).not.toContain(secret);
    });
  }

  it("is left out of a held draft against the screen drawn when it is sent", async () => {
    // The first draft's answer draws a secret question the screen did not
    // hold; the draft held meanwhile is narrowed again before it is sent.
    const { transport, drafts } = hostTransport(detailsWith([]));
    const machine = await started(transport);
    const first = machine.draft({ first_name: "Rosa" });
    const held = machine.draft({ first_name: "Rosa", library_pin: secret });
    drafts[0]?.settle.resolve(detailsWith([pin]).answer);
    await flushed();
    drafts[1]?.settle.resolve(detailsWith([pin]).answer);
    await Promise.all([first, held]);
    expect(drafts).toHaveLength(2);
    expect(drafts[1]?.request.draft).toEqual({ first_name: "Rosa" });
  });

  it("is left out by withoutSecrets, which copies and never changes what it is handed", () => {
    const responses = { first_name: "Rosa", library_pin: secret };
    const kept = withoutSecrets(responses, [pin as never]);
    expect(kept).toEqual({ first_name: "Rosa" });
    expect(responses).toEqual({ first_name: "Rosa", library_pin: secret });
    expect(withoutSecrets(null as never, [])).toEqual({});
    expect(withoutSecrets([secret] as never, [])).toEqual({});
  });
});

describe("drafts asked for while one is in flight", () => {
  it("are held, one in flight at a time, and only the latest is sent", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const calls = [
      machine.draft({ first_name: "R" }),
      machine.draft({ first_name: "Ro" }),
      machine.draft({ first_name: "Ros" }),
      machine.draft({ first_name: "Rosa" }),
    ];
    expect(drafts.map((d) => d.request.draft)).toEqual([{ first_name: "R" }]);
    drafts[0]?.settle.resolve(details.answer);
    await flushed();
    expect(drafts.map((d) => d.request.draft)).toEqual([
      { first_name: "R" },
      { first_name: "Rosa" },
    ]);
    drafts[1]?.settle.resolve(details.answer);
    await Promise.all(calls);
    expect(drafts).toHaveLength(2);

    // Nothing in flight now: the next draft is sent at once.
    void machine.draft({ first_name: "Rosa M" });
    expect(drafts).toHaveLength(3);
  });

  it("are sent after a first draft that fails", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const first = machine.draft({ first_name: "R" });
    const held = machine.draft({ first_name: "Rosa" });
    drafts[0]?.settle.reject(new JourneyError("transport", "the network is down"));
    await flushed();
    expect(drafts.map((d) => d.request.draft)).toEqual([
      { first_name: "R" },
      { first_name: "Rosa" },
    ]);
    drafts[1]?.settle.resolve(details.answer);
    await Promise.all([first, held]);
  });

  // A draft asked for in any microtask while the one in flight settles is
  // either sent by that chain or starts a new one; none is lost, and none
  // held is sent after a newer one.
  for (let ticks = 0; ticks <= 8; ticks += 1) {
    it(`asked for ${ticks} microtasks after the first settles is sent, and nothing stale after it`, async () => {
      const { transport, drafts } = hostTransport();
      const machine = await started(transport);
      /** Answers every draft sent so far and lets the answers be drawn. */
      const settleAll = async () => {
        for (let round = 0; round < 4; round += 1) {
          for (const draft of drafts) draft.settle.resolve(details.answer);
          await flushed();
        }
      };
      const sent = () => drafts.map((d) => d.request.draft.first_name);

      void machine.draft({ first_name: "a" });
      drafts[0]?.settle.resolve(details.answer);
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
      void machine.draft({ first_name: "b" });
      await settleAll();
      expect(sent()).toEqual(["a", "b"]);

      void machine.draft({ first_name: "c" });
      await settleAll();
      expect(sent()).toEqual(["a", "b", "c"]);
    });

    it(`held ${ticks} microtasks after the first settles is never sent after a newer draft`, async () => {
      const { transport, drafts } = hostTransport();
      const machine = await started(transport);
      const settleAll = async () => {
        for (let round = 0; round < 4; round += 1) {
          for (const draft of drafts) draft.settle.resolve(details.answer);
          await flushed();
        }
      };
      const sent = () => drafts.map((d) => d.request.draft.first_name);

      void machine.draft({ first_name: "a" });
      drafts[0]?.settle.resolve(details.answer);
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
      void machine.draft({ first_name: "b" });
      await flushed();
      void machine.draft({ first_name: "c" });
      await settleAll();
      // The newest draft is the last sent, and nothing is sent twice.
      expect(sent()[sent().length - 1]).toBe("c");
      expect(new Set(sent()).size).toBe(sent().length);
      expect(machine.getSnapshot().pending).toBe(false);
    });
  }
});

describe("a move made while a draft is in flight", () => {
  it("is not held behind it, and wins over its late answer", async () => {
    const { transport, drafts, payloads, moves } = hostTransport();
    const machine = await started(transport);
    const drafted = machine.draft({ first_name: "R" });
    const held = machine.draft({ first_name: "Rosa" });
    expect(machine.getSnapshot().pending).toBe(false);

    payloads.push(card);
    await machine.submit("details_submitted", { ...typing });
    expect(moves).toEqual(["submit patron_details"]);
    expect(machine.getSnapshot().answer).toBe(card.answer);

    // The late answer is the details screen re-presented: never drawn over
    // the card screen the submit moved to, and the held draft is not sent.
    drafts[0]?.settle.resolve(details.answer);
    await Promise.all([drafted, held]);
    expect(machine.getSnapshot().answer).toBe(card.answer);
    expect(drafts).toHaveLength(1);
  });

  it("wins over a late answer also when it is a back to the same screen", async () => {
    const withBack = {
      ...details,
      answer: { ...(details.answer as object), moves: { outcomes: [], back: true } },
    } as unknown as JourneyPayload;
    const { transport, drafts, payloads, moves } = hostTransport(withBack);
    const machine = await started(transport);
    const drafted = machine.draft({ first_name: "R" });
    const back = { ...withBack, answer: { ...(withBack.answer as object) } } as JourneyPayload;
    payloads.push(back);
    await machine.back();
    expect(moves).toEqual(["back patron_details"]);
    // The late answer is the same screen, re-presented before the back.
    drafts[0]?.settle.resolve({ ...(withBack.answer as object) });
    await drafted;
    expect(machine.getSnapshot().answer).toBe(back.answer);
  });

  it("wins over a late answer when a resume reads another Journey", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const drafted = machine.draft({});
    await machine.resume("another-journey");
    const resumed = machine.getSnapshot();
    drafts[0]?.settle.resolve({ ...(details.answer as object) });
    await drafted;
    expect(machine.getSnapshot()).toBe(resumed);
  });
});

describe("a draft that fails", () => {
  it("answered DRAFT_NOT_SUPPORTED turns drafts off for that Journey, and shows nothing", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const before = machine.getSnapshot();
    const seen = watch(machine);
    const drafted = machine.draft({ first_name: "R" });
    const held = machine.draft({ first_name: "Rosa" });
    drafts[0]?.settle.reject(new JourneyError("draft_not_supported", "the Journey takes no draft"));
    await flushed();
    // The draft held meanwhile is dropped, not sent.
    expect(drafts).toHaveLength(1);
    await Promise.all([drafted, held]);
    expect(machine.getSnapshot()).toBe(before);
    expect(seen).toHaveLength(1);

    // Off for the rest of that Journey: a resume of it included.
    void machine.draft({ first_name: "Rosa M" });
    await machine.resume(journey);
    void machine.draft({ first_name: "Rosa M" });
    expect(drafts).toHaveLength(1);

    // Another Journey starts with the host's setting.
    await machine.resume("another-journey");
    void machine.draft({ first_name: "Rosa" });
    expect(drafts).toHaveLength(2);
    expect(drafts[1]?.request.journey).toBe("another-journey");
  });

  it("answered DRAFT_NOT_SUPPORTED by two Journeys keeps drafts off for both", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const refuse = async () => {
      const drafted = machine.draft({ first_name: "R" });
      drafts[drafts.length - 1]?.settle.reject(
        new JourneyError("draft_not_supported", "the Journey takes no draft"),
      );
      await drafted;
    };
    await refuse();
    await machine.resume("another-journey");
    await refuse();
    expect(drafts).toHaveLength(2);

    // Back to the first Journey, then the second: off for each.
    await machine.resume(journey);
    void machine.draft({ first_name: "Rosa" });
    await machine.resume("another-journey");
    void machine.draft({ first_name: "Rosa" });
    expect(drafts).toHaveLength(2);
  });

  it("answered DRAFT_NOT_SUPPORTED by the built-in transport turns drafts off", async () => {
    const notSupported = JSON.parse(
      readFileSync(fileURLToPath(new URL("draft-not-supported.json", fixturesDir)), "utf8"),
    );
    const bodies: string[] = [];
    const fetch = async (_to: string, init: { body: string }) => {
      bodies.push(init.body);
      const body = init.body.includes("startJourney")
        ? { data: { startJourney: details } }
        : notSupported;
      return { ok: true, status: 200, json: async () => body };
    };
    const machine = await started(graphqlTransport({ url, fetch }));
    const before = machine.getSnapshot();
    await machine.draft({ first_name: "Rosa" });
    await machine.draft({ first_name: "Rosa M" });
    expect(bodies.filter((body) => body.includes('"draft"'))).toHaveLength(1);
    expect(machine.getSnapshot()).toBe(before);
  });

  const failures: [string, () => unknown][] = [
    ["in transit", () => new JourneyError("transport", "the network is down")],
    ["with the one refusal", () => new JourneyError("refused", "the Journey is refused")],
    ["with a value that is not a JourneyError", () => new Error("could not send")],
  ];

  for (const [how, reason] of failures) {
    it(`${how} keeps the drawn screen, shows no error, and drafts stay on`, async () => {
      const { transport, drafts } = hostTransport();
      const machine = await started(transport);
      const before = machine.getSnapshot();
      const drafted = machine.draft({ first_name: "R" });
      drafts[0]?.settle.reject(reason());
      await expect(drafted).resolves.toBeUndefined();
      expect(machine.getSnapshot()).toBe(before);
      void machine.draft({ first_name: "Rosa" });
      expect(drafts).toHaveLength(2);
    });
  }

  it("thrown by the transport as it is called keeps the drawn screen", async () => {
    const { transport } = hostTransport();
    const machine = await started({
      ...transport,
      draft: () => {
        throw new Error(`could not send ${secret}`);
      },
    });
    const before = machine.getSnapshot();
    await expect(machine.draft({ first_name: "R" })).resolves.toBeUndefined();
    expect(machine.getSnapshot()).toBe(before);
  });

  const answers: [string, () => unknown][] = [
    ["a done answer", () => ({ __typename: "JourneyDone", result: null })],
    ["a waiting answer", () => ({ __typename: "JourneyWaiting", reason: null, retryAfterMs: 0 })],
    ["another screen", () => card.answer],
    ["an answer that fails the guards", () => ({ __typename: "JourneyScreen" })],
    [
      "a screen holding a secret question carrying a value",
      () =>
        detailsWith([{ type: "secret_question", key: "library_pin", label: "PIN", value: secret }])
          .answer,
    ],
  ];

  it("answered with a value that throws as it is read is dropped, nothing thrown", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const before = machine.getSnapshot();
    const drafted = machine.draft({ first_name: "R" });
    const throwing = new Proxy(
      {},
      {
        get() {
          throw new Error("unreadable");
        },
      },
    );
    drafts[0]?.settle.resolve(throwing);
    await expect(drafted).resolves.toBeUndefined();
    expect(machine.getSnapshot()).toBe(before);
  });

  for (const [what, answer] of answers) {
    it(`answered with ${what} is dropped, the Journey unchanged`, async () => {
      const { transport, drafts } = hostTransport();
      const machine = await started(transport);
      const before = machine.getSnapshot();
      const drafted = machine.draft({ first_name: "R" });
      drafts[0]?.settle.resolve(answer());
      await drafted;
      expect(machine.getSnapshot()).toBe(before);
    });
  }
});

describe("the draft's request", () => {
  it("is a copy: changing the responses handed after the call changes nothing sent", async () => {
    const { transport, drafts } = hostTransport();
    const machine = await started(transport);
    const responses: Responses = { first_name: "R" };
    void machine.draft(responses);
    responses.first_name = "Rosa";
    responses.library_pin = secret;
    expect(drafts[0]?.request.draft).toEqual({ first_name: "R" });
  });
});
