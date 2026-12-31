// A host with no React: it starts, resumes, answers and subscribes to a
// Journey with what `@riddler/react/core` exports and nothing else of the
// package (ADR-0001, Decision 1). The one import from the package below is
// that entry point; keep it so. The transport is the host's own, answering
// from the fixtures under test/fixtures/journeys/, and the clock is vitest's.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createJourneyMachine,
  type JourneyAnswer,
  JourneyError,
  type JourneyMachine,
  type JourneyMachineOptions,
  type JourneyPayload,
  type JourneySnapshot,
  type JourneyTransport,
  type PollingOptions,
} from "../src/core/index.js";

/** The root field's value of a fixture. */
function fixture<T>(file: string): T {
  const url = new URL(`fixtures/journeys/${file}`, import.meta.url);
  const { data } = JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as {
    data: Record<string, T>;
  };
  return Object.values(data)[0] as T;
}

const started = fixture<JourneyPayload>("registration-start.json");
const refusedDetails = fixture<JourneyPayload>("registration-details-refused.json");
const cardChoice = fixture<JourneyPayload>("registration-card-choice.json");
const waiting = fixture<JourneyAnswer>("onboarding-waiting.json");
const done = fixture<JourneyAnswer>("onboarding-waiting-done.json");

/** The card screen with Back offered, which no registration fixture offers. */
const cardChoiceWithBack = {
  ...cardChoice,
  answer: {
    ...cardChoice.answer,
    moves: { outcomes: ["registration_submitted"], back: true },
  },
} as JourneyPayload;

/** The host's transport: it answers each call with the next reply and records the call. */
function hostTransport(replies: (JourneyPayload | JourneyAnswer)[]) {
  const calls: { operation: string; request: Record<string, unknown> }[] = [];
  const answer =
    <T>(operation: string) =>
    async (request: object): Promise<T> => {
      calls.push({ operation, request: { ...request } });
      const reply = replies.shift();
      if (reply === undefined) throw new JourneyError("transport", `no reply to ${operation}`);
      return reply as T;
    };
  const transport: JourneyTransport = {
    start: answer("start"),
    read: answer("read"),
    submit: answer("submit"),
    back: answer("back"),
  };
  return { transport, calls, operations: () => calls.map((call) => call.operation) };
}

const draws: JourneyMachineOptions["draws"] = [
  "heading",
  "text",
  "image",
  "divider",
  "text_question",
  "choice_question",
  "boolean_question",
  "secret_question",
  "button",
  "group",
  "row",
];

/** What a host draws: every state the machine tells it of. */
function drawn(machine: JourneyMachine) {
  const seen: JourneySnapshot[] = [];
  const stop = machine.subscribe(() => seen.push(machine.getSnapshot()));
  return { seen, stop };
}

const screenOf = ({ answer }: JourneySnapshot) =>
  answer?.__typename === "JourneyScreen" ? answer.screen.key : null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a host with no React, importing only the core's entry", () => {
  // Sabotage: keeping `responses` on the snapshot in the machine's `submit`
  // turns this red: the PIN is found in a state the host was told of.
  it("starts a Journey, answers its screens, goes back and is told of every change", async () => {
    const { transport, calls, operations } = hostTransport([
      started,
      refusedDetails,
      cardChoiceWithBack,
      started,
    ]);
    const machine = createJourneyMachine({ transport, draws });
    const { seen, stop } = drawn(machine);
    expect(machine.getSnapshot().status).toBe("idle");

    await machine.start({ path: "patron_registration", scope: { kind: "branch", id: "central" } });
    expect(seen.map((snapshot) => snapshot.status)).toEqual(["loading", "screen"]);
    expect(screenOf(machine.getSnapshot())).toBe("patron_details");
    expect(machine.getSnapshot().journey).toBe(started.journey);

    const pin = "library-pin-sentinel-2085";
    const responses = { first_name: "Rosa", library_pin: pin };
    await machine.submit("details_submitted", responses);
    expect(screenOf(machine.getSnapshot())).toBe("patron_details");
    expect([...machine.getSnapshot().elementFindings.keys()]).toEqual(["birth_date"]);

    await machine.submit("details_submitted", responses);
    expect(screenOf(machine.getSnapshot())).toBe("card_choice");
    await machine.back();
    expect(screenOf(machine.getSnapshot())).toBe("patron_details");

    expect(operations()).toEqual(["start", "submit", "submit", "back"]);
    expect(calls[1]?.request).toEqual({
      journey: started.journey,
      screen: "patron_details",
      outcome: "details_submitted",
      responses,
      supports: ["riddler.screens/2"],
    });

    // The PIN went to the transport and is in no state the host was told of.
    // `JSON.stringify` writes a Map and a Set as `{}`, so their contents are
    // written out beside each state.
    const told = JSON.stringify(
      seen.map((s) => [{ ...s }, [...s.elementFindings], [...s.undrawn], s.error?.message]),
    );
    expect(told).toContain("patron_details");
    expect(told).not.toContain(pin);

    const heard = seen.length;
    stop();
    await machine.read();
    expect(seen).toHaveLength(heard);
  });

  // Sabotage: polling with nothing subscribed (dropping `listeners.size` from
  // the machine's `shouldPoll`) turns this red.
  it("resumes a waiting Journey, and polls it only while it subscribes", async () => {
    const { transport, calls, operations } = hostTransport([waiting, waiting, waiting, done]);
    const polling: PollingOptions = { floorMs: 100, capMs: 2000 };
    const machine = createJourneyMachine({ transport, draws, polling });

    await machine.resume("journey-1");
    expect(machine.getSnapshot().status).toBe("waiting");
    await vi.advanceTimersByTimeAsync(60000);
    expect(operations()).toEqual(["read"]);

    // The answer's hint is 5000 ms, held to the host's cap.
    const first = drawn(machine);
    await vi.advanceTimersByTimeAsync(1999);
    expect(operations()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(operations()).toHaveLength(2);

    first.stop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(operations()).toHaveLength(2);

    const second = drawn(machine);
    await vi.advanceTimersByTimeAsync(4000);
    expect(machine.getSnapshot().status).toBe("done");
    expect(second.seen[second.seen.length - 1]?.answer).toEqual(done);
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls.map((call) => call.request.journey)).toEqual(Array(4).fill("journey-1"));
  });
});
