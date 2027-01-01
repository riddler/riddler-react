// The Journey's state: a pure state machine over a `JourneyTransport`.
//
// It holds one Journey for one client and moves it through the seven
// statuses of ADR-0001's `JourneyStatus`. It fetches nothing and touches no
// DOM: every change comes from a call a host makes, from a transport call it
// made settling, or from a poll of a waiting answer, timed through the
// scheduler seam (`scheduler.ts`) so that no timer is held here (ADR-0001,
// Decision 14). A binding reads it with
// `subscribe` and `getSnapshot`, the pair React's `useSyncExternalStore`
// takes; `getSnapshot` answers the same object until the state changes.
//
// What it does not hold: responses. A submit is handed its responses and
// passes them to the transport without keeping them, so no response value -
// a secret question's above all - is ever in a snapshot, and an error it
// keeps is one it built itself, from a kind and a message. It logs nothing.
// Holding what a visitor types is the hooks' work.
//
// Every answer passes the guards (`guards.ts`) before it is drawn, and one
// that fails them fails the Journey; a drawn screen holding an element of a
// type the client does not draw is blocked, and its submit is refused
// before the transport is called (ADR-0001, Decisions 7 and 10).
//
// A draft (ADR-0001, Decision 12) is off unless the host passes
// `drafts: true`. It re-presents the drawn screen against what the visitor
// has typed but not sent: every secret question on the drawn screen, at any
// depth, is left out of it before the transport is called, one is in flight
// at a time and the latest asked for wins, and its answer replaces the drawn
// screen with the status, the Journey and the screen key unchanged. It is
// not a move: it never sets `pending`, never blocks a submit or a back, and
// a move made while it is in flight wins over its answer. A draft that fails
// is dropped without an error; one answered `DRAFT_NOT_SUPPORTED` turns
// drafts off for that Journey.
//
// The entry point exports `createJourneyMachine` and the four types its
// signature names (`JourneyMachine`, `JourneyMachineOptions`,
// `JourneySnapshot` and `PollingOptions`), beside `JourneyStatus`. Everything
// else here is internal to the package.

import type { JourneyElement } from "./elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyScopeInput } from "./envelope.js";
import { areElements, carriesSecretValue, isAnswer, isPayload, undrawnElements } from "./guards.js";
import { schedulerOf } from "./scheduler.js";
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

/** One state of a Journey, as `JourneyMachine.getSnapshot` answers it; a new object on every change. */
export interface JourneySnapshot {
  readonly status: JourneyStatus;
  /**
   * The Journey's id: the one `resume` was called with, or the one the last
   * start, submit or back was answered with. Null before any of these, while
   * a start is in flight, and after a start that failed, unless it was
   * answered with findings.
   */
  readonly journey: string | null;
  /** The answer drawn: a screen, waiting or done; null in every other status. */
  readonly answer: JourneyAnswer | null;
  /**
   * Every finding the last start, submit or back was answered with. A submit
   * or a back answered with findings keeps the drawn screen; a start answered
   * with them has no screen to keep, so its status is `failed`. Emptied when a
   * start or a resume is called, when an answer other than a draft's is drawn,
   * and when the Journey is refused or fails for any other reason.
   */
  readonly findings: readonly JourneyFinding[];
  /** The findings whose `elementKey` names an element of the drawn screen, by that key. */
  readonly elementFindings: ReadonlyMap<string, readonly JourneyFinding[]>;
  /**
   * The findings that name no element of the drawn screen: the screen's own.
   * Every finding, where no screen is drawn.
   */
  readonly screenFindings: readonly JourneyFinding[];
  /**
   * True while the latest start, resume, read, submit or back has not
   * settled; a poll is a read. A draft never sets it, and a call that a later
   * start or resume overtook no longer counts, settled or not.
   */
  readonly pending: boolean;
  /**
   * True when the drawn screen holds an element, at any depth of a `group` or
   * a `row`, whose type the client does not draw. A submit of a blocked
   * screen is refused before the transport is called; Back is not blocked.
   * Also true for a waiting answer whose `reason` is `unsupported_elements`:
   * the server will not present the screen to the sets the client names, so
   * the answer is never polled (ADR-0001, Decision 5).
   */
  readonly blocked: boolean;
  /**
   * The elements of the drawn screen the client does not draw, each the
   * object the answer carries. What such an element itself holds is not
   * listed beside it.
   */
  readonly undrawn: ReadonlySet<JourneyElement>;
  /**
   * Why the Journey is refused or failed, but for a start answered with
   * findings: its status is `failed`, `findings` says why and this is null.
   * Or, with the status still `screen`, why the last submit or back failed in
   * transit, the drawn screen kept so the visitor can try the move again; or,
   * with the status still `waiting`, why the last read failed in transit, the
   * waiting answer kept and polled again as before. Null otherwise.
   */
  readonly error: JourneyError | null;
}

/** What `createJourneyMachine` builds a Journey's state machine from. */
export interface JourneyMachineOptions {
  /** How the machine reaches the server: `graphqlTransport`, or a host's own adapter. */
  transport: JourneyTransport;
  /** The host's own set names, sent after `riddler.screens/2`. */
  sets?: readonly string[];
  /**
   * The element types the client draws; under a React binding, its
   * registry's keys. An element of any other type, at any depth, is not
   * drawn and blocks the screen it is on (ADR-0001, Decision 7).
   */
  draws: Iterable<string>;
  /** How a waiting answer is polled; each field has a default. */
  polling?: PollingOptions;
  /** Off unless true: whether `draft` asks the server at all (ADR-0001, Decision 12). */
  drafts?: boolean;
}

/**
 * How a waiting answer is polled (ADR-0001, Decision 14). A number that is
 * negative or not finite is replaced by its default.
 */
export interface PollingOptions {
  /**
   * The shortest wait an answer's `retryAfterMs` is held to, in milliseconds;
   * 1000 by default.
   */
  floorMs?: number;
  /**
   * The longest wait an answer's `retryAfterMs` is held to, in milliseconds;
   * 30000 by default. It wins over a `floorMs` above it.
   */
  capMs?: number;
  /**
   * The wait where the answer's `retryAfterMs` is null, in milliseconds; 3000
   * by default. It is held to neither `floorMs` nor `capMs`.
   */
  nullHintMs?: number;
}

/** The polling numbers used where a host passes none (ADR-0001, Decision 14). */
export const pollingDefaults = Object.freeze({ floorMs: 1000, capMs: 30000, nullHintMs: 3000 });

/** The waiting reason the server answers for a screen the named sets cannot draw. */
export const unsupportedElements = "unsupported_elements";

/**
 * The three numbers a machine built with `polling` polls on: each the host's
 * where it is a finite number of zero or more, and its default otherwise.
 */
export function pollingNumbers(polling?: PollingOptions): Required<PollingOptions> {
  return {
    floorMs: wait(polling?.floorMs, pollingDefaults.floorMs),
    capMs: wait(polling?.capMs, pollingDefaults.capMs),
    nullHintMs: wait(polling?.nullHintMs, pollingDefaults.nullHintMs),
  };
}

/** How long to wait before polling a waiting answer whose hint is `retryAfterMs`. */
export function pollDelay(
  retryAfterMs: number | null,
  numbers: { floorMs: number; capMs: number; nullHintMs: number } = pollingDefaults,
): number {
  if (retryAfterMs === null || Number.isNaN(retryAfterMs)) return numbers.nullHintMs;
  return Math.min(numbers.capMs, Math.max(numbers.floorMs, retryAfterMs));
}

/** One Journey's state machine, as `createJourneyMachine` builds it. */
export interface JourneyMachine {
  /** The state now; the same object until the state changes. */
  getSnapshot(): JourneySnapshot;
  /**
   * Calls `listener` after every change; answers the function that stops it.
   * A waiting Journey is polled only while something subscribes.
   */
  subscribe(listener: () => void): () => void;
  /** Starts a Journey of `path` under `scope`. */
  start(request: { path: string; scope: JourneyScopeInput }): Promise<void>;
  /** Reads the Journey `journey`, to draw where it is. */
  resume(journey: string): Promise<void>;
  /**
   * Reads the current Journey again; ignored while `pending` is true and
   * where the machine holds no Journey. A read of a waiting answer that fails
   * in transit keeps the waiting answer, as a poll does.
   */
  read(): Promise<void>;
  /**
   * Submits the drawn screen with `outcome`; ignored unless a screen is
   * drawn, it is not blocked and `pending` is false. `responses` is handed to
   * the transport and never kept in a snapshot.
   */
  submit(outcome: string, responses: Responses): Promise<void>;
  /** Goes back from the drawn screen; ignored unless its `moves.back` is true and `pending` is false. */
  back(): Promise<void>;
  /**
   * Re-presents the drawn screen against `responses`, what the visitor has
   * typed but not sent (ADR-0001, Decision 12). Ignored unless the host
   * turned drafts on, the transport has a `draft`, a screen is drawn and
   * `pending` is false, and for a Journey that answered `DRAFT_NOT_SUPPORTED`.
   * The response of every secret question on the drawn screen is left out
   * before the transport is called. While a draft is in flight, a call is
   * held and only the latest held is sent, once the first settles. The
   * answer, a screen of the same key, replaces the drawn one; any other
   * answer is dropped, and so are a held draft and an answer overtaken by a
   * later move, read, start or resume. It steps nothing, and nothing is
   * answered to the visitor when it fails.
   */
  draft(responses: Responses): Promise<void>;
  /**
   * Stops polling, as while the page is hidden or the app is in the
   * background: a scheduled poll is cancelled and none is scheduled until
   * `resumePolling`. A read already in flight settles as usual.
   */
  pausePolling(): void;
  /**
   * Polls again after `pausePolling`: a waiting Journey is read once at
   * once, unless a read is already in flight, and the hint governs after
   * that; with nothing subscribed, the read is made on the next subscribe. A
   * waiting answer that is never polled (`blocked`) is not read. Ignored
   * unless paused.
   */
  resumePolling(): void;
}

const noFindings: readonly JourneyFinding[] = Object.freeze([]);
const noElementFindings: ReadonlyMap<string, readonly JourneyFinding[]> = new Map();
const noUndrawn: ReadonlySet<JourneyElement> = new Set();

/**
 * Where a snapshot is, for the hooks that hold what a visitor types, kept
 * beside the snapshot, whose shape is public. `screen` holds the Journey and
 * the screen's key, since two Journeys can share a key. `visit` holds how many
 * screens the machine had arrived at too, since it can leave a screen and come
 * back with nothing in the snapshot to tell the two visits apart. A draft's
 * answer is the same visit.
 */
const places = new WeakMap<JourneySnapshot, { readonly screen: string; readonly visit: string }>();
type Heard = (left: boolean) => readonly (() => void)[];
const hearers = new WeakMap<JourneyMachine, Set<Heard>>();

/**
 * Where `snapshot` is, or null where no screen is drawn: for a secret question
 * the one visit, which is all its value belongs to, and for another the
 * Journey and its screen.
 */
export function placeOf(snapshot: JourneySnapshot, secret: boolean): string | null {
  const place = places.get(snapshot);
  if (place === undefined) return null;
  return secret ? place.visit : place.screen;
}

/**
 * Calls `callback` whenever `machine` takes another answer or leaves a screen,
 * in the same step and before any subscriber is told; `left` is true where it
 * left one. Findings that name another Journey leave the screen with the answer
 * unchanged. What it answers is called in turn once every subscriber has been
 * told. It is not a subscriber: it keeps no waiting Journey polled, and it is
 * called whether or not anything subscribes. Like a subscriber, a callback that
 * throws, or a function it answered that does, stops nothing else.
 */
export function whenAnswered(machine: JourneyMachine, callback: Heard): void {
  hearers.get(machine)?.add(callback);
}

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

/**
 * Builds the state machine for one Journey over `options.transport`. It asks
 * the server nothing until `start` or `resume` is called.
 */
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
  const numbers = pollingNumbers(options.polling);
  const scheduler = schedulerOf(options);
  // The one scheduled poll, if any: its ticket and the function that cancels
  // it. A task whose ticket is no longer the current one does nothing, so a
  // scheduler that runs a cancelled task anyway cannot start a second read.
  let pollTicket: object | null = null;
  let cancelPoll: (() => void) | null = null;
  let paused = false;
  // A resume made while nothing subscribed owes its one read to the next
  // subscriber, which would otherwise wait out a whole hint.
  let readOwed = false;
  // The draft (ADR-0001, Decision 12). It is sent through its own path, not
  // through `call`: it never sets `pending` and never takes a token, so a
  // move is never held behind it, and the token it reads when it is sent
  // tells it on settling whether a move, a read, a start or a resume has
  // been made since, in which case its answer is dropped.
  const drafts = options.drafts === true;
  // Every Journey that answered `DRAFT_NOT_SUPPORTED`: drafts stay off for
  // each, a resume of it included, and any other Journey has them.
  const draftsRefused = new Set<string>();
  // The chain of drafts in flight, if any, and the latest draft asked for
  // and not yet sent: its body, the secrets already out, and the token in
  // force when it was asked for. Only the body of the one held is kept,
  // never what the host handed a call. The callback that takes `held` is
  // the one that clears `drafting`, so a draft asked for at any moment is
  // either sent by the chain in flight or starts a new one.
  let drafting: Promise<void> | null = null;
  let held: { body: Responses; token: number } | null = null;
  // Where the machine is, and how many screens it has arrived at (`places`).
  let here: string | null = null;
  let visits = 0;
  const heard = new Set<Heard>();

  /**
   * Records where the snapshot now is, and tells who asked when its answer is
   * not `last` or a screen was left; answers what they left to do once the
   * subscribers are told.
   */
  function locate(last: JourneyAnswer | null): (() => void)[] {
    const { answer, journey } = snapshot;
    const now =
      answer !== null && isScreen(answer) ? JSON.stringify([journey, screenKey(answer)]) : null;
    const left = here !== null && now !== here;
    if (now !== here && now !== null) visits += 1;
    here = now;
    if (now !== null) places.set(snapshot, { screen: now, visit: `${visits} ${now}` });
    const after: (() => void)[] = [];
    if (answer === last && !left) return after;
    for (const callback of heard) {
      try {
        after.push(...callback(left));
      } catch {}
    }
    return after;
  }

  function set(next: Partial<JourneySnapshot>): void {
    const last = snapshot.answer;
    snapshot = Object.freeze({ ...snapshot, ...next });
    const after = locate(last);
    for (const listener of [...listeners, ...after]) {
      // A listener is the host's; one that throws neither stops the others
      // nor leaves the state half made.
      try {
        listener();
      } catch {}
    }
    updatePoll();
  }

  /** True while a poll should be scheduled: a waiting answer worth asking again, watched, not paused. */
  function shouldPoll(): boolean {
    const { status, answer, pending } = snapshot;
    if (status !== "waiting" || pending || paused || listeners.size === 0) return false;
    return answer?.__typename === "JourneyWaiting" && answer.reason !== unsupportedElements;
  }

  function stopPoll(): void {
    const cancel = cancelPoll;
    pollTicket = null;
    cancelPoll = null;
    if (cancel === null) return;
    try {
      cancel();
    } catch {}
  }

  /** Schedules the next poll where one should be and none is, and cancels one that should not be. */
  function updatePoll(): void {
    if (!shouldPoll()) {
      stopPoll();
      return;
    }
    if (pollTicket !== null) return;
    const answer = snapshot.answer as Extract<JourneyAnswer, { __typename: "JourneyWaiting" }>;
    const ticket = {};
    pollTicket = ticket;
    let cancel: () => void;
    try {
      cancel = scheduler.schedule(
        () => {
          if (pollTicket !== ticket) return;
          pollTicket = null;
          cancelPoll = null;
          if (shouldPoll()) void read();
        },
        pollDelay(answer.retryAfterMs, numbers),
      );
    } catch {
      // A scheduler that throws schedules nothing; the Journey stays waiting.
      if (pollTicket === ticket) pollTicket = null;
      return;
    }
    if (pollTicket === ticket) cancelPoll = cancel;
  }

  function read(): Promise<void> {
    const { journey } = snapshot;
    if (journey === null || snapshot.pending) return Promise.resolve();
    return call(
      {},
      () => transport.read({ journey, supports }),
      (answer) => showAnswer(answer, journey),
      "waiting",
    );
  }

  function call<T>(
    patch: Partial<JourneySnapshot>,
    operation: () => Promise<T>,
    settle: (value: T) => void,
    keep: "screen" | "waiting" | null = null,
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
        if (token === latest) rejected(reason, keep);
      },
    );
  }

  function rejected(reason: unknown, keep: "screen" | "waiting" | null): void {
    // What is kept is always an error of the core's own making. A value
    // that is not a `JourneyError` is replaced, never copied: its message
    // could carry anything the adapter saw, a response included. A
    // `JourneyError` is rebuilt from its kind and its message alone, so a
    // `cause` or any other field an adapter hung on it - the request it
    // sent, say - is never kept (ADR-0001, Decision 11).
    const error = isJourneyError(reason)
      ? new JourneyError(reason.kind, messageOf(reason))
      : new JourneyError(
          "transport",
          "the transport rejected with a value that is not a JourneyError",
        );
    // A submit or a back that failed in transit leaves the drawn screen as
    // it was, its findings included, so a network blip strands no one and
    // the move can be made again. A refusal, an invalid scope and every
    // other kind end what the client may show, as on any other call. A
    // read of a waiting answer that failed in transit keeps the waiting
    // answer the same way, and the next poll is scheduled on its hint.
    if (keep !== null && error.kind === "transport" && snapshot.status === keep) {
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
      // A waiting answer for elements the named sets cannot draw is shown
      // with the blocked-screen notice; it is never polled (`shouldPoll`).
      const blocked =
        answer.__typename === "JourneyWaiting" && answer.reason === unsupportedElements;
      set({ ...cleared, status: statusOf(answer), journey, answer, blocked });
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

  /** The drawn screen, when a draft may be sent from it; null otherwise. */
  function draftable(): JourneyScreenAnswer | null {
    const { journey, answer, status, pending } = snapshot;
    if (!drafts || typeof transport.draft !== "function") return null;
    if (journey === null || draftsRefused.has(journey) || pending || status !== "screen") {
      return null;
    }
    if (answer === null || !isScreen(answer) || screenKey(answer) === null) return null;
    return answer;
  }

  /** `responses` without the response of any secret question on `screen`, at any depth. */
  function draftOf(responses: Responses, screen: JourneyScreenAnswer): Responses {
    return withoutSecrets(responses, screen.elements);
  }

  /**
   * Takes the held draft and sends it, then the next held when that one
   * settles, and so on; answers null, clearing `held`, when there is none to
   * send: none held, no screen a draft may be sent from, or a move, a read,
   * a start or a resume made since it was asked for.
   */
  function sendHeld(): Promise<void> | null {
    const next = held;
    held = null;
    const drawn = draftable();
    if (next === null || drawn === null || next.token !== latest) return null;
    // Narrowed again against the screen drawn now, which the answer of the
    // draft before it may have replaced.
    return sendDraft(draftOf(next.body, drawn), drawn).then(() => {
      const chain = sendHeld();
      if (chain === null) drafting = null;
      return chain ?? undefined;
    });
  }

  /** Sends `body` as a draft of the drawn `screen`; settles once its answer is drawn or dropped. */
  function sendDraft(body: Responses, screen: JourneyScreenAnswer): Promise<void> {
    const journey = snapshot.journey as string;
    const key = screenKey(screen);
    const token = latest;
    let promise: Promise<unknown>;
    try {
      promise = Promise.resolve(
        (transport.draft as NonNullable<JourneyTransport["draft"]>)({
          journey,
          draft: body,
          supports,
        }),
      );
    } catch (thrown) {
      promise = Promise.reject(thrown);
    }
    return promise.then(
      (answer) => {
        // An answer that throws as it is read is dropped like any other
        // the draft cannot draw: nothing is thrown into the host.
        try {
          presentDraft(answer, journey, key, token);
        } catch {}
      },
      (reason: unknown) => {
        // No error a draft is rejected with reaches the snapshot: the
        // drawn screen stays, and the next move is unaffected.
        if (isJourneyError(reason) && reason.kind === "draft_not_supported") {
          draftsRefused.add(journey);
        }
      },
    );
  }

  /** Draws a draft's answer in place of the drawn screen, when nothing has moved since it was sent. */
  function presentDraft(answer: unknown, journey: string, key: string | null, token: number): void {
    if (token !== latest || snapshot.journey !== journey || draftable() === null) return;
    // Only a screen of the same key is a re-present; anything else - a
    // waiting or done answer, another screen, an answer that fails the
    // guards - is dropped, and the next move asks the server again.
    if (!isAnswer(answer) || !isScreen(answer) || screenKey(answer) !== key) return;
    const undrawn = undrawnElements(answer.elements, draws);
    // The status, the Journey, the error and the findings of the last move
    // stay; the findings are placed again on the elements now drawn.
    set({ answer, blocked: undrawn.size > 0, undrawn, ...placed(snapshot.findings, answer) });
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

  const machine: JourneyMachine = {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      if (readOwed) {
        readOwed = false;
        if (shouldPoll()) {
          stopPoll();
          void read();
        }
      }
      updatePoll();
      return () => {
        listeners.delete(listener);
        updatePoll();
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

    read,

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
        "screen",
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
      return call({}, () => transport.back({ journey, screen, supports }), showPayload, "screen");
    },

    draft(responses) {
      const screen = draftable();
      if (screen === null) return Promise.resolve();
      held = { body: draftOf(responses, screen), token: latest };
      if (drafting !== null) return drafting;
      drafting = sendHeld();
      return drafting ?? Promise.resolve();
    },

    pausePolling() {
      paused = true;
      readOwed = false;
      stopPoll();
    },

    resumePolling() {
      if (!paused) return;
      paused = false;
      // One read on return, then the hint governs; a read still in flight
      // is not doubled, and its answer schedules the next poll.
      if (shouldPoll()) {
        stopPoll();
        void read();
        return;
      }
      readOwed = listeners.size === 0;
      updatePoll();
    },
  };
  hearers.set(machine, heard);
  return machine;
}

/**
 * A copy of `responses` without the response of any `secret_question` in
 * `elements`, at any depth: inside a `group` or a `row`, and inside any other
 * element that holds elements, whether the client draws it or not. A value
 * that is not a plain object is `{}`.
 */
export function withoutSecrets(
  responses: Responses,
  elements: readonly JourneyElement[],
): Responses {
  if (typeof responses !== "object" || responses === null || Array.isArray(responses)) return {};
  const secrets = new Set<string>();
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const element of list) {
      if (typeof element !== "object" || element === null) continue;
      const { type, key, elements: children } = element as Record<string, unknown>;
      if (type === "secret_question" && typeof key === "string") secrets.add(key);
      walk(children);
    }
  };
  walk(elements);
  return Object.fromEntries(Object.entries(responses).filter(([key]) => !secrets.has(key)));
}

/** A host's wait in milliseconds, or `fallback` where it is not a finite number of zero or more. */
function wait(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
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
    if (!areElements(elements)) return "the screen answer holds an element with no string type";
    return carriesSecretValue(elements)
      ? "the screen answer holds a secret question carrying a value"
      : "the screen answer lacks a field a screen requires";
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

/** A `JourneyError`'s message, or a fixed sentence where another copy's error carries no text. */
function messageOf(error: JourneyError): string {
  const { message } = error as { message?: unknown };
  return typeof message === "string"
    ? message
    : "the transport rejected with an error whose message is not text";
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
