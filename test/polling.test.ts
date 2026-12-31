// Polling a waiting Journey on the server's retry hint (ADR-0001, Decisions 5
// and 14), driven on a fake clock: vitest's fake `setTimeout`, which the
// default scheduler reads from `globalThis` at call time, and, where the seam
// itself is under test, a hand-held scheduler. The answers are the recorded
// and hand-written fixtures under test/fixtures/journeys/, read unchanged.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JourneyAnswer } from "../src/core/envelope.js";
import {
  createJourneyMachine,
  type PollingOptions,
  pollDelay,
  pollingDefaults,
} from "../src/core/journey.js";
import { type PollScheduler, timeoutScheduler, withScheduler } from "../src/core/scheduler.js";
import { JourneyError, type JourneyTransport } from "../src/core/transport.js";

/** The `journey` field of a fixture's recorded response. */
function fixture(file: string): JourneyAnswer {
  const text = readFileSync(
    fileURLToPath(new URL(`fixtures/journeys/${file}`, import.meta.url)),
    "utf8",
  );
  return (JSON.parse(text) as { data: { journey: JourneyAnswer } }).data.journey;
}

const waiting = fixture("onboarding-waiting.json");
const waitingDone = fixture("onboarding-waiting-done.json");
const waitingNoHint = fixture("waiting-no-retry.json");
const unsupported = fixture("home-branch-without-set.json");
const branchScreen = fixture("home-branch-with-set.json");

interface Held {
  operation: string;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
}

/** A transport whose calls are recorded and held until the test settles them. */
function fakeTransport() {
  const calls: Held[] = [];
  const hold = (operation: string) => (): Promise<never> =>
    new Promise((resolve, reject) => {
      calls.push({ operation, resolve: resolve as (value: unknown) => void, reject });
    });
  const transport = {
    start: hold("start"),
    read: hold("read"),
    submit: hold("submit"),
    back: hold("back"),
  } as unknown as JourneyTransport;
  const reads = () => calls.filter((call) => call.operation === "read").length;
  async function answer(value: unknown): Promise<void> {
    const call = calls[calls.length - 1];
    if (!call) throw new Error("no call to answer");
    call.resolve(value);
    await settled();
  }
  async function fail(reason: unknown): Promise<void> {
    const call = calls[calls.length - 1];
    if (!call) throw new Error("no call to fail");
    call.reject(reason);
    await settled();
  }
  return { transport, calls, reads, answer, fail };
}

async function settled(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

/** The types the onboarding's screens hold. */
const draws = ["heading", "text", "choice_question", "button", "branch_picker", "group", "row"];

/** A watched machine resumed onto `first`, the first read answered. */
async function waitingOn(first: unknown, polling?: PollingOptions, scheduler?: PollScheduler) {
  const fake = fakeTransport();
  const options = { transport: fake.transport, draws, ...(polling ? { polling } : {}) };
  const machine = createJourneyMachine(scheduler ? withScheduler(options, scheduler) : options);
  const stop = machine.subscribe(() => {});
  void machine.resume("journey-1");
  await fake.answer(first);
  return { fake, machine, stop };
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settled();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the delay before a poll", () => {
  it("is the hint clamped to a floor of 1000 ms and a cap of 30000 ms, 3000 ms where it is null", () => {
    expect(pollingDefaults).toEqual({ floorMs: 1000, capMs: 30000, nullHintMs: 3000 });
    expect(pollDelay(5000)).toBe(5000);
    expect(pollDelay(10)).toBe(1000);
    expect(pollDelay(0)).toBe(1000);
    expect(pollDelay(120000)).toBe(30000);
    expect(pollDelay(null)).toBe(3000);
    expect(pollDelay(Number.NaN)).toBe(3000);
    expect(pollDelay(Number.POSITIVE_INFINITY)).toBe(30000);
  });

  it("takes the host's numbers in place of each default", () => {
    const numbers = { floorMs: 2000, capMs: 4000, nullHintMs: 2500 };
    expect(pollDelay(10, numbers)).toBe(2000);
    expect(pollDelay(9000, numbers)).toBe(4000);
    expect(pollDelay(null, numbers)).toBe(2500);
  });
});

describe("a waiting answer", () => {
  it("is read again after its retryAfterMs, and polling stops on done", async () => {
    const { fake, machine } = await waitingOn(waiting);
    expect(machine.getSnapshot()).toMatchObject({ status: "waiting", blocked: false });
    await advance(4999);
    expect(fake.reads()).toBe(1);
    await advance(1);
    expect(fake.reads()).toBe(2);
    await fake.answer(waitingDone);
    expect(machine.getSnapshot().status).toBe("done");
    await advance(60000);
    expect(fake.reads()).toBe(2);
  });

  it("keeps polling while the answer stays waiting", async () => {
    const { fake } = await waitingOn(waiting);
    await advance(5000);
    await fake.answer(waiting);
    await advance(5000);
    expect(fake.reads()).toBe(3);
  });

  it("is read again after 3000 ms where the hint is null", async () => {
    const { fake } = await waitingOn(waitingNoHint);
    await advance(2999);
    expect(fake.reads()).toBe(1);
    await advance(1);
    expect(fake.reads()).toBe(2);
  });

  it("waits no less than the floor and no more than the cap", async () => {
    const short = await waitingOn({ ...waiting, retryAfterMs: 10 });
    await advance(999);
    expect(short.fake.reads()).toBe(1);
    await advance(1);
    expect(short.fake.reads()).toBe(2);
    short.stop();

    const long = await waitingOn({ ...waiting, retryAfterMs: 120000 });
    await advance(29999);
    expect(long.fake.reads()).toBe(1);
    await advance(1);
    expect(long.fake.reads()).toBe(2);
  });

  it("is polled on the host's numbers where the host passes them", async () => {
    const polling = { floorMs: 2000, capMs: 4000, nullHintMs: 2500 };
    const short = await waitingOn({ ...waiting, retryAfterMs: 10 }, polling);
    await advance(1999);
    expect(short.fake.reads()).toBe(1);
    await advance(1);
    expect(short.fake.reads()).toBe(2);
    short.stop();

    const long = await waitingOn(waiting, polling);
    await advance(3999);
    expect(long.fake.reads()).toBe(1);
    await advance(1);
    expect(long.fake.reads()).toBe(2);
    long.stop();

    const none = await waitingOn(waitingNoHint, polling);
    await advance(2499);
    expect(none.fake.reads()).toBe(1);
    await advance(1);
    expect(none.fake.reads()).toBe(2);
  });

  it("is polled on the defaults where a host's number is not a finite wait", async () => {
    const polling = { floorMs: Number.NaN, capMs: -1, nullHintMs: Number.POSITIVE_INFINITY };
    const short = await waitingOn({ ...waiting, retryAfterMs: 10 }, polling);
    await advance(999);
    expect(short.fake.reads()).toBe(1);
    await advance(1);
    expect(short.fake.reads()).toBe(2);
    short.stop();

    const none = await waitingOn(waitingNoHint, polling);
    await advance(2999);
    expect(none.fake.reads()).toBe(1);
    await advance(1);
    expect(none.fake.reads()).toBe(2);
  });

  it("answered by a start is polled as well", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport, draws });
    machine.subscribe(() => {});
    void machine.start({ path: "branch_onboarding", scope: { kind: "branch", id: "central" } });
    await fake.answer({ journey: "journey-1", answer: waiting, findings: [] });
    await advance(5000);
    expect(fake.calls.map((call) => call.operation)).toEqual(["start", "read"]);
  });
});

describe("a waiting answer for elements the client does not draw", () => {
  it("is never polled, and is shown with the blocked-screen notice", async () => {
    const { fake, machine } = await waitingOn(unsupported);
    expect(machine.getSnapshot()).toMatchObject({
      status: "waiting",
      answer: unsupported,
      blocked: true,
    });
    await advance(120000);
    expect(fake.reads()).toBe(1);
    machine.pausePolling();
    machine.resumePolling();
    await advance(120000);
    expect(fake.reads()).toBe(1);
  });

  it("is never handed to a scheduler", async () => {
    const schedule = vi.fn<PollScheduler["schedule"]>(() => () => {});
    await waitingOn(unsupported, undefined, { schedule });
    expect(schedule).not.toHaveBeenCalled();
  });
});

describe("polling stops", () => {
  it("on a screen", async () => {
    const { fake, machine } = await waitingOn(waiting);
    await advance(5000);
    await fake.answer(branchScreen);
    expect(machine.getSnapshot().status).toBe("screen");
    await advance(60000);
    expect(fake.reads()).toBe(2);
  });

  it("on a refusal", async () => {
    const { fake, machine } = await waitingOn(waiting);
    await advance(5000);
    await fake.fail(new JourneyError("refused", "refused"));
    expect(machine.getSnapshot().status).toBe("refused");
    await advance(60000);
    expect(fake.reads()).toBe(2);
  });

  it("on the last unsubscribe, and starts again on a new one", async () => {
    const { fake, machine, stop } = await waitingOn(waiting);
    const stopOther = machine.subscribe(() => {});
    stop();
    await advance(5000);
    expect(fake.reads()).toBe(2);
    await fake.answer(waiting);
    stopOther();
    await advance(60000);
    expect(fake.reads()).toBe(2);
    machine.subscribe(() => {});
    await advance(5000);
    expect(fake.reads()).toBe(3);
  });

  it("before anything subscribes", async () => {
    const fake = fakeTransport();
    const machine = createJourneyMachine({ transport: fake.transport, draws });
    void machine.resume("journey-1");
    await fake.answer(waiting);
    await advance(60000);
    expect(fake.reads()).toBe(1);
  });
});

describe("one poll in flight", () => {
  it("never a second read while the first has not settled", async () => {
    const { fake, machine } = await waitingOn(waiting);
    await advance(5000);
    expect(fake.reads()).toBe(2);
    await advance(60000);
    void machine.read();
    expect(fake.reads()).toBe(2);
    machine.pausePolling();
    machine.resumePolling();
    expect(fake.reads()).toBe(2);
    await fake.answer(waiting);
    await advance(5000);
    expect(fake.reads()).toBe(3);
  });

  it("a host's own read cancels the scheduled poll in its place", async () => {
    const { fake, machine } = await waitingOn(waiting);
    await advance(2000);
    void machine.read();
    expect(fake.reads()).toBe(2);
    await advance(3000);
    expect(fake.reads()).toBe(2);
    await fake.answer(waiting);
    await advance(5000);
    expect(fake.reads()).toBe(3);
  });
});

describe("pause and resume", () => {
  it("pause cancels the scheduled poll, and resume reads once at once", async () => {
    const { fake, machine } = await waitingOn(waiting);
    machine.pausePolling();
    await advance(60000);
    expect(fake.reads()).toBe(1);
    machine.resumePolling();
    expect(fake.reads()).toBe(2);
    await fake.answer(waiting);
    await advance(4999);
    expect(fake.reads()).toBe(2);
    await advance(1);
    expect(fake.reads()).toBe(3);
  });

  it("resume without a pause reads nothing", async () => {
    const { fake, machine } = await waitingOn(waiting);
    machine.resumePolling();
    expect(fake.reads()).toBe(1);
    await advance(5000);
    expect(fake.reads()).toBe(2);
  });

  it("a read in flight when paused schedules nothing when it settles, and is not doubled on resume", async () => {
    const { fake, machine } = await waitingOn(waiting);
    await advance(5000);
    machine.pausePolling();
    await fake.answer(waiting);
    await advance(60000);
    expect(fake.reads()).toBe(2);
    machine.resumePolling();
    expect(fake.reads()).toBe(3);
  });

  it("resume with nothing subscribed reads once on the next subscribe", async () => {
    const { fake, machine, stop } = await waitingOn(waiting);
    machine.pausePolling();
    stop();
    machine.resumePolling();
    expect(fake.reads()).toBe(1);
    machine.subscribe(() => {});
    expect(fake.reads()).toBe(2);
    await fake.answer(waiting);
    await advance(4999);
    expect(fake.reads()).toBe(2);
    await advance(1);
    expect(fake.reads()).toBe(3);
  });

  it("a pause after a resume with nothing subscribed owes no read", async () => {
    const { fake, machine, stop } = await waitingOn(waiting);
    machine.pausePolling();
    stop();
    machine.resumePolling();
    machine.pausePolling();
    machine.subscribe(() => {});
    await advance(60000);
    expect(fake.reads()).toBe(1);
  });

  it("resume on a screen reads nothing", async () => {
    const { fake, machine } = await waitingOn(branchScreen);
    machine.pausePolling();
    machine.resumePolling();
    await advance(60000);
    expect(fake.reads()).toBe(1);
  });
});

describe("a poll that fails in transit", () => {
  it("keeps the waiting answer with the error, and polls again on its hint", async () => {
    const { fake, machine } = await waitingOn(waiting);
    await advance(5000);
    const blip = new JourneyError("transport", "the network is down");
    await fake.fail(blip);
    expect(machine.getSnapshot()).toMatchObject({
      status: "waiting",
      answer: waiting,
      error: blip,
      pending: false,
    });
    await advance(5000);
    expect(fake.reads()).toBe(3);
    await fake.answer(waitingDone);
    expect(machine.getSnapshot()).toMatchObject({ status: "done", error: null });
  });

  it("keeps the waiting answer for a host's own read as well", async () => {
    const { fake, machine } = await waitingOn(waiting);
    void machine.read();
    const blip = new JourneyError("transport", "the network is down");
    await fake.fail(blip);
    expect(machine.getSnapshot()).toMatchObject({
      status: "waiting",
      answer: waiting,
      error: blip,
    });
    await advance(5000);
    expect(fake.reads()).toBe(3);
  });

  it("of any other kind fails the Journey, and polling stops", async () => {
    const { fake, machine } = await waitingOn(waiting);
    await advance(5000);
    await fake.fail(new JourneyError("invalid_scope", "invalid scope"));
    expect(machine.getSnapshot().status).toBe("failed");
    await advance(60000);
    expect(fake.reads()).toBe(2);
  });
});

describe("the scheduler seam", () => {
  it("is handed each poll with its delay, and is cancelled on a pause", async () => {
    const tasks: { task: () => void; ms: number; cancelled: boolean }[] = [];
    const scheduler: PollScheduler = {
      schedule(task, ms) {
        const entry = { task, ms, cancelled: false };
        tasks.push(entry);
        return () => {
          entry.cancelled = true;
        };
      },
    };
    const { fake, machine } = await waitingOn(waiting, undefined, scheduler);
    expect(tasks.map((entry) => entry.ms)).toEqual([5000]);
    machine.pausePolling();
    expect(tasks[0]?.cancelled).toBe(true);
    // A scheduler that runs a cancelled task anyway starts no read.
    tasks[0]?.task();
    await settled();
    expect(fake.reads()).toBe(1);
    machine.resumePolling();
    expect(fake.reads()).toBe(2);
    await fake.answer(waiting);
    expect(tasks.map((entry) => entry.ms)).toEqual([5000, 5000]);
    tasks[1]?.task();
    tasks[1]?.task();
    await settled();
    expect(fake.reads()).toBe(3);
  });

  it("that throws schedules nothing and leaves the Journey waiting", async () => {
    const scheduler: PollScheduler = {
      schedule() {
        throw new Error("no timers here");
      },
    };
    const { fake, machine } = await waitingOn(waiting, undefined, scheduler);
    expect(machine.getSnapshot().status).toBe("waiting");
    await advance(60000);
    expect(fake.reads()).toBe(1);
  });

  it("whose cancel throws is still let go", async () => {
    const scheduler: PollScheduler = {
      schedule: () => () => {
        throw new Error("cannot cancel");
      },
    };
    const { fake, machine } = await waitingOn(waiting, undefined, scheduler);
    expect(() => machine.pausePolling()).not.toThrow();
    machine.resumePolling();
    expect(fake.reads()).toBe(2);
  });

  it("is cancelled when a host read starts, and a stale task starts no read", async () => {
    const tasks: { task: () => void; cancelled: boolean }[] = [];
    const scheduler: PollScheduler = {
      schedule(task) {
        const entry = { task, cancelled: false };
        tasks.push(entry);
        return () => {
          entry.cancelled = true;
        };
      },
    };
    const { fake, machine, stop } = await waitingOn(waiting, undefined, scheduler);
    void machine.read();
    expect(tasks[0]?.cancelled).toBe(true);
    await fake.answer(waiting);
    // The poll scheduled after that read is let go on the last unsubscribe
    // and another is scheduled on a new subscriber; the first, run late,
    // finds the Journey pollable and still starts nothing.
    stop();
    expect(tasks[1]?.cancelled).toBe(true);
    machine.subscribe(() => {});
    expect(tasks).toHaveLength(3);
    tasks[1]?.task();
    await settled();
    expect(fake.reads()).toBe(2);
    tasks[2]?.task();
    await settled();
    expect(fake.reads()).toBe(3);
  });
});

describe("the default scheduler", () => {
  it("reads setTimeout from globalThis when a poll is scheduled", () => {
    const task = vi.fn();
    const cancel = timeoutScheduler.schedule(task, 1000);
    vi.advanceTimersByTime(999);
    expect(task).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(task).toHaveBeenCalledTimes(1);
    const cancelled = vi.fn();
    timeoutScheduler.schedule(cancelled, 1000)();
    vi.advanceTimersByTime(1000);
    expect(cancelled).not.toHaveBeenCalled();
    cancel();
  });

  it("schedules nothing on an engine with no timer", () => {
    const timers = globalThis as { setTimeout?: unknown };
    const set = timers.setTimeout;
    try {
      timers.setTimeout = undefined;
      const cancel = timeoutScheduler.schedule(vi.fn(), 10);
      expect(() => cancel()).not.toThrow();
    } finally {
      timers.setTimeout = set;
    }
  });

  it("cancels nothing, and throws nothing, on an engine with no clearTimeout", () => {
    const timers = globalThis as { clearTimeout?: unknown };
    const clear = timers.clearTimeout;
    const task = vi.fn();
    const cancel = timeoutScheduler.schedule(task, 10);
    try {
      timers.clearTimeout = undefined;
      expect(() => cancel()).not.toThrow();
    } finally {
      timers.clearTimeout = clear;
    }
    vi.advanceTimersByTime(10);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("is written without a timer module or a Node or DOM global", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../src/core/scheduler.ts", import.meta.url)),
      "utf8",
    );
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\b(window|document|process|setImmediate)\b\s*[(.]/);
  });
});
