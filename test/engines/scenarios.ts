// The Journey scenarios the engine proof runs: every state transition the
// core's machine has, driven through the built-in GraphQL transport over a
// fake `fetch` that answers from the fixtures under test/fixtures/journeys/.
//
// This module is run twice by `scripts/hermes-conformance.mjs`, once under a
// server runtime and once under the Hermes command-line VM, and the two event
// logs are compared line by line. It is also run by the suite
// (`test/engine-scenarios.test.ts`), which holds each scenario to what it is
// meant to show, so a scenario that silently stopped reaching its transition
// would turn the suite red before it turned the proof meaningless.
//
// It reaches nothing outside the language: the fixtures arrive as an
// argument, nothing is printed, and no timer, microtask queue or module of a
// host is used. The VM has no module loader and no filesystem, so reading the
// fixtures is the caller's work. The fake scheduler holds a poll until a step
// runs it, so time never passes on either engine.
//
// An event names what happened and copies no response value: a request is
// logged by its root field, its variables' names and its `supports`; a submit
// or a draft by the keys it carried. No value a visitor typed is in the log.

import type { JourneyAnswer, JourneyScopeInput } from "../../src/core/envelope.js";
import { graphqlTransport } from "../../src/core/graphql-transport.js";
import { createJourneyMachine, type JourneySnapshot } from "../../src/core/journey.js";
import { type PollScheduler, withScheduler } from "../../src/core/scheduler.js";
import type { Responses } from "../../src/core/transport.js";

/** One entry of `fixtures.json`, as far as the scenarios read it. */
export interface FixtureEntry {
  file: string;
  operation: "journey" | "startJourney" | "submitJourney" | "goBack";
}

/** The fixtures a run is handed: the index's entries and each file's parsed body. */
export interface Fixtures {
  entries: readonly FixtureEntry[];
  bodies: Readonly<Record<string, unknown>>;
}

/** One line of a scenario's log. */
export type ScenarioEvent =
  | { step: string }
  | { request: RequestSeen }
  | { scheduled: number }
  | { cancelled: true }
  | { snapshot: SnapshotSeen };

export interface RequestSeen {
  field: string;
  variables: string[];
  supports: unknown;
  keys: string[] | null;
  answeredWith: string;
}

export interface SnapshotSeen {
  status: JourneySnapshot["status"];
  journey: string | null;
  answer: unknown;
  pending: boolean;
  blocked: boolean;
  undrawn: string[];
  findings: string[];
  elementFindings: string[];
  screenFindings: number;
  error: { kind: string; message: string } | null;
}

export interface ScenarioResult {
  scenario: string;
  events: ScenarioEvent[];
}

/**
 * The answer the fake `fetch` gives one request: a fixture file; a fixture
 * file changed by `edit` on a copy, for a move the reference embedder does not
 * answer (`edited` says how, and the log carries it); or a failure in transit.
 */
type Reply =
  | string
  | { file: string; edited: string; edit(body: Body, bodies: Fixtures["bodies"]): void }
  | { fail: "network" };

/** A fixture's body, as an edit reads it: the `data` object, by root field. */
type Body = { data: Record<string, Record<string, unknown> | undefined> };

/** Everything a scenario step may do to the machine. */
interface Driver {
  start(path: string, scope?: JourneyScopeInput): Promise<void>;
  resume(journey: string): Promise<void>;
  read(): Promise<void>;
  submit(responses?: Responses): Promise<void>;
  back(): Promise<void>;
  draft(responses: Responses): Promise<void>;
  tick(): Promise<void>;
  pause(): void;
  unpause(): Promise<void>;
}

interface Scenario {
  name: string;
  replies: readonly Reply[];
  sets?: readonly string[];
  draws?: readonly string[];
  drafts?: boolean;
  run(driver: Driver): Promise<void>;
}

/** Every riddler type the default registry draws. */
const riddlerTypes: readonly string[] = [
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

const branchScope: JourneyScopeInput = { kind: "branch", id: "central" };
const patronScope: JourneyScopeInput = { kind: "patron", id: "patron-1" };

const onboardingScreens = [
  "onboarding-catalogue-source.json",
  "onboarding-catalogue-schedule.json",
  "onboarding-catalogue-contact.json",
  "onboarding-reading-list-source.json",
  "onboarding-reading-list-when.json",
  "onboarding-reading-list-titles.json",
  "onboarding-reader-model.json",
  "onboarding-reader-place.json",
  "onboarding-reader-test.json",
  "onboarding-finished.json",
];

/** The scenarios, in the order a run takes them. */
export const scenarios: readonly Scenario[] = [
  {
    name: "a start, a submit, a back and every screen to done",
    replies: [
      "onboarding-start.json",
      "onboarding-integrations.json",
      "onboarding-back.json",
      "onboarding-integrations.json",
      ...onboardingScreens,
      "onboarding-done.json",
    ],
    async run(d) {
      await d.start("library/onboarding", branchScope);
      await d.submit({ branch_name: "Central" });
      await d.back();
      await d.submit({ branch_name: "Central" });
      for (let index = 0; index <= onboardingScreens.length; index += 1) await d.submit();
    },
  },
  {
    name: "a read of a Journey by its id, and a read again",
    replies: ["registration-details-screens-2.json", "registration-details-screens-2.json"],
    async run(d) {
      await d.resume("journey-registration");
      await d.read();
    },
  },
  {
    name: "a submit answered with findings, then taken",
    replies: [
      "registration-start.json",
      "registration-details-refused.json",
      "registration-card-choice.json",
      "registration-done.json",
    ],
    async run(d) {
      await d.start("library/patron-registration", patronScope);
      await d.submit({ first_name: "Ada", birth_date: "2999-01-01" });
      await d.submit({ first_name: "Ada", birth_date: "1990-01-01" });
      await d.submit({ card_type: "adult" });
    },
  },
  {
    name: "the one refusal, for a missing Journey and for another visitor's",
    replies: ["refusal-missing.json", "refusal-outsider.json"],
    async run(d) {
      await d.resume("journey-missing");
      await d.resume("journey-registration");
    },
  },
  {
    name: "a start under a scope the server refuses",
    replies: ["invalid-scope.json"],
    async run(d) {
      await d.start("library/onboarding", { kind: "", id: "" });
    },
  },
  {
    name: "a waiting answer polled on its hint to done",
    replies: ["onboarding-waiting.json", "onboarding-waiting-done.json"],
    async run(d) {
      await d.resume("journey-onboarding");
      await d.tick();
    },
  },
  {
    name: "a waiting answer with no hint, paused and polled again on return",
    replies: ["waiting-no-retry.json", "onboarding-waiting-done.json"],
    async run(d) {
      await d.resume("journey-onboarding");
      d.pause();
      await d.unpause();
    },
  },
  {
    name: "a waiting answer kept when a poll fails in transit, then polled to a screen",
    replies: [
      "onboarding-waiting.json",
      { fail: "network" },
      "registration-details-screens-2.json",
    ],
    async run(d) {
      await d.resume("journey-onboarding");
      await d.tick();
      await d.tick();
    },
  },
  {
    name: "a drawn screen read again and answered with the refusal",
    replies: ["registration-details-screens-2.json", "refusal-outsider.json"],
    async run(d) {
      await d.resume("journey-registration");
      await d.read();
    },
  },
  {
    name: "a submit answered with a waiting answer, polled to done",
    replies: [
      "onboarding-start.json",
      {
        file: "onboarding-integrations.json",
        edited: "its answer replaced by the waiting answer of onboarding-waiting.json",
        edit(body, bodies) {
          const waiting = (bodies["onboarding-waiting.json"] as Body).data.journey;
          const payload = body.data.submitJourney;
          if (payload !== undefined) payload.answer = waiting;
        },
      },
      "onboarding-waiting-done.json",
    ],
    async run(d) {
      await d.start("library/onboarding", branchScope);
      await d.submit({ branch_name: "Central" });
      await d.tick();
    },
  },
  {
    name: "an answer that fails the guards, failing the Journey",
    replies: [
      {
        file: "onboarding-start.json",
        edited: "its screen's moves taken out",
        edit(body) {
          const answer = body.data.startJourney?.answer as Record<string, unknown> | undefined;
          if (answer !== undefined) delete answer.moves;
        },
      },
    ],
    async run(d) {
      await d.start("library/onboarding", branchScope);
    },
  },
  {
    name: "Back from a screen the client cannot submit",
    replies: [
      {
        file: "unknown-element.json",
        edited: "its moves offering Back",
        edit(body) {
          const moves = body.data.journey?.moves as Record<string, unknown> | undefined;
          if (moves !== undefined) moves.back = true;
        },
      },
      "onboarding-back.json",
    ],
    async run(d) {
      await d.resume("journey-onboarding");
      await d.submit({ branch_name: "Central" });
      await d.back();
    },
  },
  {
    name: "a screen holding an element the client does not draw, its submit refused",
    replies: ["unknown-element.json"],
    async run(d) {
      await d.resume("journey-onboarding");
      await d.submit({ branch_name: "Central" });
    },
  },
  {
    name: "a waiting answer for elements the named sets cannot draw, never polled",
    replies: ["home-branch-without-set.json"],
    async run(d) {
      await d.resume("journey-home-branch");
      await d.tick();
    },
  },
  {
    name: "a host's own set named and its element drawn",
    replies: ["home-branch-with-set.json"],
    sets: ["library.kinds/1"],
    draws: [...riddlerTypes, "branch_picker"],
    async run(d) {
      await d.resume("journey-home-branch");
    },
  },
  {
    name: "the drawn screen kept after a submit fails in transit",
    replies: ["onboarding-start.json", { fail: "network" }, "onboarding-integrations.json"],
    async run(d) {
      await d.start("library/onboarding", branchScope);
      await d.submit({ branch_name: "Central" });
      await d.submit({ branch_name: "Central" });
    },
  },
  {
    name: "a draft re-presenting the drawn screen",
    replies: [
      "registration-start.json",
      "registration-card-choice.json",
      "registration-card-choice-draft.json",
    ],
    drafts: true,
    async run(d) {
      await d.start("library/patron-registration", patronScope);
      await d.submit({ first_name: "Ada", birth_date: "1990-01-01" });
      await d.draft({ card_type: "family" });
    },
  },
  {
    name: "a draft answered DRAFT_NOT_SUPPORTED, and drafts off after it",
    replies: ["registration-card-choice-draft.json", "draft-not-supported.json"],
    drafts: true,
    async run(d) {
      await d.resume("journey-registration");
      await d.draft({ card_type: "family" });
      await d.draft({ card_type: "adult" });
    },
  },
];

/** Runs every scenario, in order; one result each. */
export async function runScenarios(fixtures: Fixtures): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];
  for (const scenario of scenarios) results.push(await runScenario(scenario, fixtures));
  return results;
}

/** The root field a request's document asks for. */
function rootField(query: string): string {
  const match = /\b(startJourney|submitJourney|goBack|journey)\s*\(/.exec(query);
  return match?.[1] ?? "unknown";
}

async function runScenario(scenario: Scenario, fixtures: Fixtures): Promise<ScenarioResult> {
  const events: ScenarioEvent[] = [];
  const replies = [...scenario.replies];
  const operationOf = new Map(fixtures.entries.map((entry) => [entry.file, entry.operation]));

  // The fake `fetch`: it answers each request with the scenario's next reply,
  // and a request whose root field is not the one the fixture was recorded
  // for is answered with a failure, so a scenario out of step shows in the
  // log as a transport error rather than as a plausible answer.
  const fetch = (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { query: string; variables: Record<string, unknown> };
    const field = rootField(body.query);
    const reply = replies.shift();
    const carried = body.variables.responses ?? body.variables.draft;
    const keys =
      carried !== undefined && carried !== null && typeof carried === "object"
        ? Object.keys(carried).sort()
        : null;
    const seen: RequestSeen = {
      field,
      variables: Object.keys(body.variables).sort(),
      supports: body.variables.supports,
      keys,
      answeredWith:
        reply === undefined
          ? "nothing"
          : typeof reply === "string"
            ? reply
            : "file" in reply
              ? `${reply.file}, ${reply.edited}`
              : "failure",
    };
    events.push({ request: seen });
    if (reply === undefined || (typeof reply !== "string" && !("file" in reply))) {
      return Promise.reject(new Error("the request failed in transit"));
    }
    const file = typeof reply === "string" ? reply : reply.file;
    if (operationOf.get(file) !== field) {
      return Promise.reject(new Error(`a ${field} request answered with ${file}`));
    }
    let answer = fixtures.bodies[file];
    if (typeof reply !== "string") {
      const copy = JSON.parse(JSON.stringify(answer)) as Body;
      reply.edit(copy, fixtures.bodies);
      answer = copy;
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(answer) });
  };

  const held: Array<() => void> = [];
  const scheduler: PollScheduler = {
    schedule(task, ms) {
      events.push({ scheduled: ms });
      held.push(task);
      return () => {
        const at = held.indexOf(task);
        if (at !== -1) held.splice(at, 1);
        events.push({ cancelled: true });
      };
    },
  };

  const options = {
    transport: graphqlTransport({ url: "https://library.example/graphql", fetch }),
    draws: scenario.draws ?? riddlerTypes,
    sets: scenario.sets ?? [],
    drafts: scenario.drafts === true,
  };
  const machine = createJourneyMachine(withScheduler(options, scheduler));
  machine.subscribe(() => {
    events.push({ snapshot: seenOf(machine.getSnapshot()) });
  });

  const step = async (name: string, action: () => Promise<void> | void): Promise<void> => {
    events.push({ step: name });
    await action();
    await settled();
  };
  const outcome = (): string => {
    const answer = machine.getSnapshot().answer;
    return answer?.__typename === "JourneyScreen" ? (answer.moves.outcomes[0] ?? "") : "";
  };

  const driver: Driver = {
    start: (path, scope = branchScope) => step("start", () => machine.start({ path, scope })),
    resume: (journey) => step("resume", () => machine.resume(journey)),
    read: () => step("read", () => machine.read()),
    submit: (responses = {}) => step("submit", () => machine.submit(outcome(), responses)),
    back: () => step("back", () => machine.back()),
    draft: (responses) => step("draft", () => machine.draft(responses)),
    tick: () =>
      step("tick", () => {
        const task = held.shift();
        if (task !== undefined) task();
      }),
    pause: () => {
      events.push({ step: "pause" });
      machine.pausePolling();
    },
    unpause: () => step("unpause", () => machine.resumePolling()),
  };

  try {
    await scenario.run(driver);
  } catch (error) {
    events.push({ step: `threw: ${error instanceof Error ? error.message : String(error)}` });
  }
  return { scenario: scenario.name, events };
}

/**
 * Lets every promise a step started settle: a poll's read is started by the
 * scheduler's task and not returned to the step. The number of turns is
 * fixed, so both engines take exactly the same ones.
 */
async function settled(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
}

function seenOf(snapshot: JourneySnapshot): SnapshotSeen {
  return {
    status: snapshot.status,
    journey: snapshot.journey,
    answer: answerSeen(snapshot.answer),
    pending: snapshot.pending,
    blocked: snapshot.blocked,
    undrawn: [...snapshot.undrawn].map((element) => `${element.type}:${element.key ?? ""}`),
    findings: snapshot.findings.map((finding) => `${finding.code}:${finding.elementKey ?? ""}`),
    elementFindings: [...snapshot.elementFindings.keys()].sort(),
    screenFindings: snapshot.screenFindings.length,
    error: snapshot.error ? { kind: snapshot.error.kind, message: snapshot.error.message } : null,
  };
}

function answerSeen(answer: JourneyAnswer | null): unknown {
  if (answer === null) return null;
  switch (answer.__typename) {
    case "JourneyScreen":
      return {
        typename: answer.__typename,
        screen: answer.screen.key,
        back: answer.moves.back,
        outcomes: answer.moves.outcomes,
        elements: keysOf(answer.elements),
      };
    case "JourneyWaiting":
      return { typename: answer.__typename, reason: answer.reason, hint: answer.retryAfterMs };
    default:
      return { typename: answer.__typename };
  }
}

/** Every element of a screen, at any depth, as its type and key, in document order. */
function keysOf(elements: readonly unknown[]): string[] {
  const keys: string[] = [];
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const element of list) {
      const { type, key, elements: children } = element as Record<string, unknown>;
      keys.push(`${String(type)}:${String(key)}`);
      walk(children);
    }
  };
  walk(elements);
  return keys;
}
