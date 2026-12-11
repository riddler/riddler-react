// The Journey's state: a pure state machine over a `JourneyTransport`.
//
// It holds one Journey for one client and moves it through the seven
// statuses of ADR-0001's `JourneyStatus`. It schedules nothing, fetches
// nothing and touches no DOM: every change comes from a call a host makes or
// from a transport call it made settling. A binding reads it with
// `subscribe` and `getSnapshot`, the pair React's `useSyncExternalStore`
// takes; `getSnapshot` answers the same object until the state changes.
//
// What it does not hold: responses. A submit is handed its responses and
// passes them to the transport without keeping them, so no response value -
// a secret question's above all - is ever in a snapshot. Holding what a
// visitor types is the hooks' work.
//
// Every answer passes the guards (`guards.ts`) before it is drawn, and one
// that fails them fails the Journey; a drawn screen holding an element of a
// type the client does not draw is blocked, and its submit is refused
// before the transport is called (ADR-0001, Decisions 7 and 10).
//
// It is internal to the core: the entry point does not export it.

import type { JourneyElement } from "./elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyScopeInput } from "./envelope.js";
import { areElements, isAnswer, isPayload, undrawnElements } from "./guards.js";
import { JourneyError, type JourneyTransport, type Responses } from "./transport.js";

/** Where a Journey is for the client (ADR-0001, "TypeScript signatures"). */
export type JourneyStatus =
  | "idle"
  | "loading"
  | "screen"
  | "waiting"
  | "done"
  | "refused"
  | "failed";

/** A screen answer. */
export type JourneyScreenAnswer = Extract<JourneyAnswer, { __typename: "JourneyScreen" }>;

/** riddler's own set of element types, named first on every request. */
export const riddlerSet = "riddler.screens/2";

/** One state of the machine; a new object on every change. */
export interface JourneySnapshot {
  readonly status: JourneyStatus;
  /** The Journey's id, once a start or a resume has named one. */
  readonly journey: string | null;
  /** The answer drawn: a screen, waiting or done; null in every other status. */
  readonly answer: JourneyAnswer | null;
  /** Every finding the last submit or back was answered with. */
  readonly findings: readonly JourneyFinding[];
  /** The findings whose `elementKey` names an element of the drawn screen, by that key. */
  readonly elementFindings: ReadonlyMap<string, readonly JourneyFinding[]>;
  /** The findings that name no element of the drawn screen: the screen's own. */
  readonly screenFindings: readonly JourneyFinding[];
  /** True while a transport call this machine made has not settled. */
  readonly pending: boolean;
  /**
   * True when the drawn screen holds an element, at any depth of a `group` or
   * a `row`, whose type the client does not draw. A submit of a blocked
   * screen is refused before the transport is called; Back is not blocked.
   */
  readonly blocked: boolean;
  /** The elements of the drawn screen the client does not draw, each the object the answer carries. */
  readonly undrawn: ReadonlySet<JourneyElement>;
  /**
   * Why the Journey is refused or failed; or, with the status still
   * `screen`, why the last submit or back failed in transit, the drawn
   * screen kept so the visitor can try the move again. Null otherwise.
   */
  readonly error: JourneyError | null;
}

export interface JourneyMachineOptions {
  transport: JourneyTransport;
  /** The host's own set names, sent after `riddler.screens/2`. */
  sets?: readonly string[];
  /**
   * The element types the client draws: the host's registry's keys. An
   * element of any other type, at any depth, is not drawn and blocks the
   * screen it is on (ADR-0001, Decision 7).
   */
  draws: Iterable<string>;
}

export interface JourneyMachine {
  getSnapshot(): JourneySnapshot;
  /** Calls `listener` after every change; answers the function that stops it. */
  subscribe(listener: () => void): () => void;
  /** Starts a Journey of `path` under `scope`. */
  start(request: { path: string; scope: JourneyScopeInput }): Promise<void>;
  /** Reads the Journey `journey`, to draw where it is. */
  resume(journey: string): Promise<void>;
  /** Reads the current Journey again; ignored while a call is in flight. */
  read(): Promise<void>;
  /** Submits the drawn screen with `outcome`; ignored unless a screen is drawn and nothing is in flight. */
  submit(outcome: string, responses: Responses): Promise<void>;
  /** Goes back from the drawn screen; ignored unless its `moves.back` is true and nothing is in flight. */
  back(): Promise<void>;
}

const noFindings: readonly JourneyFinding[] = Object.freeze([]);
const noElementFindings: ReadonlyMap<string, readonly JourneyFinding[]> = new Map();
const noUndrawn: ReadonlySet<JourneyElement> = new Set();

const initial: JourneySnapshot = Object.freeze({
  status: "idle",
  journey: null,
  answer: null,
  findings: noFindings,
  elementFindings: noElementFindings,
  screenFindings: noFindings,
  pending: false,
  blocked: false,
  undrawn: noUndrawn,
  error: null,
});

/** The names a request carries in `supports`: riddler's set, then the host's. */
export function supportsFor(sets: readonly string[] = []): readonly string[] {
  const names = [riddlerSet];
  for (const name of sets) {
    if (!names.includes(name)) names.push(name);
  }
  return Object.freeze(names);
}

/** Builds the state machine for one Journey over `options.transport`. */
export function createJourneyMachine(options: JourneyMachineOptions): JourneyMachine {
  const { transport } = options;
  const supports = supportsFor(options.sets);
  const draws: ReadonlySet<string> = new Set(options.draws);
  const listeners = new Set<() => void>();
  let snapshot: JourneySnapshot = initial;
  // Each call that reaches the transport takes the next token; a settling
  // call changes the state only while its token is still the latest, so a
  // start or a resume made later wins over an earlier call still in flight.
  let latest = 0;

  function set(next: Partial<JourneySnapshot>): void {
    snapshot = Object.freeze({ ...snapshot, ...next });
    for (const listener of [...listeners]) {
      // A listener is the host's; one that throws neither stops the others
      // nor leaves the state half made.
      try {
        listener();
      } catch {}
    }
  }

  function call<T>(
    patch: Partial<JourneySnapshot>,
    operation: () => Promise<T>,
    settle: (value: T) => void,
    keepScreen = false,
  ): Promise<void> {
    latest += 1;
    const token = latest;
    set({ ...patch, pending: true });
    let promise: Promise<T>;
    try {
      promise = Promise.resolve(operation());
    } catch (thrown) {
      promise = Promise.reject(thrown);
    }
    return promise.then(
      (value) => {
        if (token !== latest) return;
        try {
          settle(value);
        } catch {
          failed("the answer could not be read");
        }
      },
      (reason: unknown) => {
        if (token === latest) rejected(reason, keepScreen);
      },
    );
  }

  function rejected(reason: unknown, keepScreen: boolean): void {
    // A value that is not a `JourneyError` is replaced, never copied: its
    // message could carry anything the adapter saw, a response included.
    const error = isJourneyError(reason)
      ? reason
      : new JourneyError(
          "transport",
          "the transport rejected with a value that is not a JourneyError",
        );
    // A submit or a back that failed in transit leaves the drawn screen as
    // it was, its findings included, so a network blip strands no one and
    // the move can be made again. A refusal, an invalid scope and every
    // other kind end what the client may show, as on any other call.
    if (keepScreen && error.kind === "transport" && snapshot.status === "screen") {
      set({ pending: false, error });
      return;
    }
    set({
      ...cleared,
      status: error.kind === "refused" ? "refused" : "failed",
      error,
    });
  }

  function failed(message: string): void {
    set({ ...cleared, status: "failed", error: new JourneyError("transport", message) });
  }

  function showAnswer(answer: unknown, journey: string | null): void {
    // The guards run on every answer before it is drawn; one that fails them
    // fails the Journey with a fixed message that copies nothing from it.
    if (!isAnswer(answer)) {
      failed(failedGuardMessage(answer));
      return;
    }
    if (!isScreen(answer)) {
      set({ ...cleared, status: statusOf(answer), journey, answer });
      return;
    }
    const undrawn = undrawnElements(answer.elements, draws);
    set({
      ...cleared,
      status: "screen",
      journey,
      answer,
      blocked: undrawn.size > 0,
      undrawn,
    });
  }

  function showPayload(payload: unknown): void {
    if (!isPayload(payload)) {
      failed("the payload is not a journey, an answer and a findings list");
      return;
    }
    if (payload.findings.length === 0) {
      showAnswer(payload.answer, payload.journey);
      return;
    }
    const drawn = snapshot.answer !== null && isScreen(snapshot.answer) ? snapshot.answer : null;
    if (drawn === null) {
      // Findings with no screen to keep them on: the Journey cannot go on.
      set({
        ...cleared,
        status: "failed",
        journey: payload.journey,
        findings: payload.findings,
        screenFindings: payload.findings,
      });
      return;
    }
    set({
      pending: false,
      status: "screen",
      journey: payload.journey,
      error: null,
      ...placed(payload.findings, drawn),
    });
  }

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start({ path, scope }) {
      return call(
        { ...cleared, status: "loading", journey: null },
        () => transport.start({ path, scope, supports }),
        showPayload,
      );
    },

    resume(journey) {
      return call(
        { ...cleared, status: "loading", journey },
        () => transport.read({ journey, supports }),
        (answer) => showAnswer(answer, journey),
      );
    },

    read() {
      const { journey } = snapshot;
      if (journey === null || snapshot.pending) return Promise.resolve();
      return call(
        {},
        () => transport.read({ journey, supports }),
        (answer) => showAnswer(answer, journey),
      );
    },

    submit(outcome, responses) {
      const { journey, answer } = snapshot;
      if (journey === null || snapshot.pending || snapshot.status !== "screen") {
        return Promise.resolve();
      }
      if (answer === null || !isScreen(answer)) return Promise.resolve();
      const screen = screenKey(answer);
      // The fallback: a screen holding an element the client does not draw is
      // never sent, whatever a component asked for.
      if (screen === null || snapshot.blocked) return Promise.resolve();
      return call(
        {},
        () => transport.submit({ journey, screen, outcome, responses, supports }),
        showPayload,
        true,
      );
    },

    back() {
      const { journey, answer } = snapshot;
      if (journey === null || snapshot.pending || snapshot.status !== "screen") {
        return Promise.resolve();
      }
      if (answer === null || !isScreen(answer) || answer.moves?.back !== true) {
        return Promise.resolve();
      }
      const screen = screenKey(answer);
      if (screen === null) return Promise.resolve();
      return call({}, () => transport.back({ journey, screen, supports }), showPayload, true);
    },
  };
}

/** What every new answer, refusal and failure resets. */
const cleared: Partial<JourneySnapshot> = Object.freeze({
  answer: null,
  findings: noFindings,
  elementFindings: noElementFindings,
  screenFindings: noFindings,
  pending: false,
  blocked: false,
  undrawn: noUndrawn,
  error: null,
});

/** Splits `findings` into those on an element of `screen`, by key, and the screen's own. */
export function placed(
  findings: readonly JourneyFinding[],
  screen: JourneyScreenAnswer,
): Pick<JourneySnapshot, "findings" | "elementFindings" | "screenFindings"> {
  const keys = elementKeys(screen.elements);
  const elementFindings = new Map<string, JourneyFinding[]>();
  const screenFindings: JourneyFinding[] = [];
  for (const finding of findings) {
    const key = finding.elementKey;
    if (key !== null && keys.has(key)) {
      const held = elementFindings.get(key);
      if (held) held.push(finding);
      else elementFindings.set(key, [finding]);
    } else {
      screenFindings.push(finding);
    }
  }
  return { findings, elementFindings, screenFindings };
}

/** Every element key in `elements`, at any depth of a `group` or a `row`. */
export function elementKeys(elements: readonly JourneyElement[]): Set<string> {
  const keys = new Set<string>();
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const element of list) {
      if (typeof element !== "object" || element === null) continue;
      const { key, elements: children } = element as { key?: unknown; elements?: unknown };
      if (typeof key === "string") keys.add(key);
      walk(children);
    }
  };
  walk(elements);
  return keys;
}

function statusOf(answer: JourneyAnswer): "screen" | "waiting" | "done" {
  switch (answer.__typename) {
    case "JourneyScreen":
      return "screen";
    case "JourneyWaiting":
      return "waiting";
    default:
      return "done";
  }
}

/** Why an answer failed the guards, in a fixed sentence that copies nothing from it. */
function failedGuardMessage(answer: unknown): string {
  const typename =
    typeof answer === "object" && answer !== null
      ? (answer as { __typename?: unknown }).__typename
      : undefined;
  if (typename === "JourneyScreen") {
    const { elements } = answer as { elements?: unknown };
    return areElements(elements)
      ? "the screen answer lacks a field a screen requires"
      : "the screen answer holds an element with no string type";
  }
  if (typename === "JourneyWaiting") return "the waiting answer carries a field of the wrong type";
  return "the answer is not a screen, waiting or done";
}

function isScreen(answer: JourneyAnswer): answer is JourneyScreenAnswer {
  return answer.__typename === "JourneyScreen";
}

/** The drawn screen's key, or null where the answer carries none. */
function screenKey(answer: JourneyScreenAnswer): string | null {
  const key = (answer.screen as { key?: unknown } | null | undefined)?.key;
  return typeof key === "string" ? key : null;
}

/**
 * A `JourneyError`, or an error of the same name and a string `kind` from
 * another copy of this package, which `instanceof` would not recognise.
 */
function isJourneyError(value: unknown): value is JourneyError {
  if (value instanceof JourneyError) return true;
  if (typeof value !== "object" || value === null) return false;
  const { name, kind } = value as { name?: unknown; kind?: unknown };
  return name === "JourneyError" && typeof kind === "string";
}
