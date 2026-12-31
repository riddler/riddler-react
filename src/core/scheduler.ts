// The seam a waiting Journey's poll is timed through (ADR-0001, Decision 14).
//
// The Journey's state machine (`journey.ts`) holds no timer of its own: it
// hands each poll to a scheduler and keeps the function that cancels it. The
// default reads `setTimeout` and `clearTimeout` from `globalThis` when a poll
// is scheduled, not when this module loads, so a test's fake clock installed
// later is the one used, and no timer module is imported: every engine the
// package runs on - a browser, Hermes, Node - defines both on its global
// object.
//
// It is internal to the core: the entry point exports none of it, and no
// option of `createJourneyMachine` names it. The package's own tests time the
// polls by hand through `withScheduler`, which ties a scheduler to one options
// object without adding a field to it.

/** Runs a task after a delay; answers the function that cancels it. */
export interface PollScheduler {
  schedule(task: () => void, ms: number): () => void;
}

type SetTimeout = (task: () => void, ms: number) => unknown;
type ClearTimeout = (handle: unknown) => void;

/** The default scheduler: the engine's own `setTimeout`, read at call time. */
export const timeoutScheduler: PollScheduler = {
  schedule(task, ms) {
    const timers = globalThis as { setTimeout?: SetTimeout; clearTimeout?: ClearTimeout };
    const set = timers.setTimeout;
    // An engine with no timer at all cannot poll; the Journey stays waiting
    // and the host may ask again with `read`.
    if (typeof set !== "function") return () => {};
    const handle = set(task, ms);
    return () => {
      const clear = timers.clearTimeout;
      if (typeof clear === "function") clear(handle);
    };
  },
};

const schedulers = new WeakMap<object, PollScheduler>();

/** Ties `scheduler` to the machine built from `options`, and answers `options`. */
export function withScheduler<Options extends object>(
  options: Options,
  scheduler: PollScheduler,
): Options {
  schedulers.set(options, scheduler);
  return options;
}

/** The scheduler tied to `options`, or the default. */
export function schedulerOf(options: object): PollScheduler {
  return schedulers.get(options) ?? timeoutScheduler;
}
