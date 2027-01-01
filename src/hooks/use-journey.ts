// `useJourney`, as both React bindings build it (ADR-0001, "TypeScript
// signatures").
//
// This folder is shared by the React DOM binding and the React Native
// binding. It imports React and nothing the DOM or React Native defines; the
// gate's neutrality stage holds it to that. Each binding builds its own
// `useJourney` here, with its own default components and, for the DOM, the
// watch that pauses polling while the page is hidden.
//
// The hook builds one Journey machine from the core and reads it through
// `useSyncExternalStore`. The registry is the binding's default components
// with the host's `components` merged over them; the types it holds are the
// types the machine draws, so an element of any other type blocks its screen
// in the core, and a component in the registry cannot change that. Every
// request names `riddler.screens/2` and then the host's `sets`, in the
// transport's `supports`.

import { useEffect, useInsertionEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  createJourneyMachine,
  type JourneyMachine,
  type JourneySnapshot,
  placeOf,
  pollingNumbers,
} from "../core/journey.js";
import type { JourneyTransport } from "../core/transport.js";
import { createResponseStore, type ResponseStore } from "./responses.js";
import type { ComponentMap, JourneyHandle, Registry, UseJourneyOptions } from "./types.js";

/**
 * Watches for the page or the app going to the background: calls `pause`
 * when it does and `resume` when it returns; answers the function that stops
 * watching, or nothing when there is nothing to watch.
 */
export type BackgroundWatch = (pause: () => void, resume: () => void) => (() => void) | undefined;

/** What a binding's renderer reads from a handle, beside what a host reads. */
export interface JourneyInternals {
  readonly machine: JourneyMachine;
  readonly snapshot: JourneySnapshot;
  readonly store: ResponseStore;
  readonly components: Registry;
}

const internals = new WeakMap<JourneyHandle, JourneyInternals>();

/** The start or resume one machine was asked for, as the next machine built for the same Journey reads it. */
interface Begun {
  readonly machine: JourneyMachine;
  readonly key: string;
  /** False while the effect that asked for it is torn down. */
  live: boolean;
  /** True when its turn came while its effect was torn down, so it has not begun yet. */
  skipped: boolean;
  /** The entry it waits for, dropped once that one has settled. */
  previous: Begun | null;
  /** The Journey the entries before it held, read once the one it waited for settled. */
  inherited: string | null;
  /** Settles once its start or resume, and every one it waited for, has settled. */
  settled: Promise<void>;
}

/** The Journey an entry's machine holds, or else the one the entries before it held. */
function heldBy(entry: Begun): string | null {
  return entry.machine.getSnapshot().journey ?? entry.inherited;
}

/** The cleanup for an entry's effect: it marks the entry torn down. */
function tearDown(entry: Begun): () => void {
  return () => {
    entry.live = false;
  };
}

/**
 * Begins `entry` at once, or once the entry it waits for has settled. Kept
 * outside the effect, so that no closure the effect keeps holds an earlier
 * entry, and through it an earlier machine, after that one has settled.
 */
function afterPrevious(
  entry: Begun,
  current: () => boolean,
  begin: (entry: Begun) => Promise<void>,
): Promise<void> {
  const { previous } = entry;
  if (previous === null) return begin(entry);
  return previous.settled.then(() => {
    entry.inherited = heldBy(previous);
    entry.previous = null;
    if (entry.live && current()) return begin(entry);
    entry.skipped = true;
    return undefined;
  });
}

/** The machine, the snapshot, the store and the registry behind a handle `useJourney` answered. */
export function internalsOf(handle: JourneyHandle): JourneyInternals | undefined {
  return internals.get(handle);
}

/**
 * The registry: the binding's defaults with the host's components merged over
 * them. An entry that holds no component - an `undefined` a host's own code
 * left in its map, say - is dropped, so its type is one the client does not
 * draw and takes the fallback, never one the core counts as drawn while
 * nothing draws it.
 */
export function registry(defaults: Registry, components?: ComponentMap): Registry {
  const merged: { [type: string]: Registry[string] } = {};
  for (const [type, component] of Object.entries({ ...defaults, ...components })) {
    // A component written for one type's element is handed only that type's
    // elements (`ElementView`), so it is held as a component of any one's.
    if (isComponent(component)) merged[type] = component as Registry[string];
  }
  return Object.freeze(merged);
}

/** True for a value React can draw as a component: a function, or a memo, forward-ref or lazy object. */
function isComponent(value: unknown): boolean {
  return typeof value === "function" || (typeof value === "object" && value !== null);
}

/**
 * A transport that calls whichever transport the host passed last, so a host
 * that builds its transport inline on every render builds no new machine.
 * Its `draft` is read when the machine reads it, and is absent while the
 * host's transport has none.
 */
function following(latest: { readonly current: JourneyTransport }): JourneyTransport {
  const forwarding: Omit<JourneyTransport, "draft"> & {
    readonly draft: JourneyTransport["draft"];
  } = {
    start: (request) => latest.current.start(request),
    read: (request) => latest.current.read(request),
    submit: (request) => latest.current.submit(request),
    back: (request) => latest.current.back(request),
    get draft() {
      const transport = latest.current;
      return typeof transport.draft === "function" ? transport.draft.bind(transport) : undefined;
    },
  };
  return forwarding as JourneyTransport;
}

/** Has React draw each question a rebuild emptied. */
function drawEmptied(draws: readonly (() => void)[]): void {
  for (const draw of draws) {
    // On a React 18 legacy root, a host's component may throw out of this.
    try {
      draw();
    } catch {}
  }
}

/** Builds a binding's `useJourney` over its default components. */
export function createUseJourney(
  defaults: Registry,
  background?: BackgroundWatch,
): (options: UseJourneyOptions) => JourneyHandle {
  return function useJourney(options: UseJourneyOptions): JourneyHandle {
    const { transport, journey, start, components, sets, drafts, polling } = options;
    const merged = useMemo(() => registry(defaults, components), [components]);
    const latestTransport = useRef(transport);
    latestTransport.current = transport;
    const forwarded = useMemo(() => following(latestTransport), []);
    // The machine is built again only when what it was built from changes:
    // the set names, in the host's order, the types drawn, the draft setting
    // or one of the three numbers it polls on. A host's transport,
    // components or polling numbers passed inline on every render build none.
    // The numbers are read as the core reads them, so an invalid one is its
    // default here too.
    const setsKey = JSON.stringify(sets ?? []);
    const drawsKey = JSON.stringify(Object.keys(merged).sort());
    const { floorMs, capMs, nullHintMs } = pollingNumbers(polling);
    const machine = useMemo(
      () =>
        createJourneyMachine({
          transport: forwarded,
          sets: JSON.parse(setsKey) as string[],
          draws: JSON.parse(drawsKey) as string[],
          polling: { floorMs, capMs, nullHintMs },
          drafts: drafts === true,
        }),
      [forwarded, setsKey, drawsKey, floorMs, capMs, nullHintMs, drafts],
    );
    const store = useMemo(() => createResponseStore(machine, drafts === true), [machine, drafts]);
    const snapshot = useSyncExternalStore(
      machine.subscribe,
      machine.getSnapshot,
      machine.getSnapshot,
    );

    // A store the hook no longer answers with is emptied of every secret once,
    // in the commit of the rebuild that replaces it: from then on, a question
    // still drawn from a handle kept past that rebuild neither sends nor is
    // answered what was typed before. An insertion effect runs in the commit itself,
    // inside a hidden `Activity` too, where a passive one waits until it is
    // shown again; code that runs earlier in the same commit still finds the
    // value. It may set no state, so a microtask has React draw the questions
    // empty. What is typed into such a question after the clear is that
    // handle's own, and no later rebuild reaches it.
    const lastStore = useRef(store);
    useInsertionEffect(() => {
      const last = lastStore.current;
      if (last === store) return;
      lastStore.current = store;
      const draws = last.end();
      void Promise.resolve().then(() => drawEmptied(draws));
    }, [store]);

    // One start or resume per machine and per Journey asked for, so a
    // development double effect starts no second Journey. A machine built
    // again for the same Journey asked for - the host changed its sets, its
    // components' types, its polling numbers or its draft setting - first
    // waits for the last machine's start or resume to settle, then resumes
    // the Journey that one (or one before it) holds, so a start still in
    // flight at the rebuild is never sent twice; only where no machine before
    // it holds a Journey does it start again. A machine whose turn comes while
    // its effect is torn down (unmounted, or hidden by an Activity) asks for
    // nothing then, and begins when its effect is set up again, which it never
    // is once unmounted.
    const begun = useRef<Begun | null>(null);
    const startKey =
      journey !== undefined
        ? JSON.stringify(["journey", journey])
        : start !== undefined
          ? JSON.stringify(["start", start.path, start.scope.kind, start.scope.id])
          : null;
    useEffect(() => {
      if (startKey === null) return undefined;
      const asked = JSON.parse(startKey) as [string, ...string[]];
      const begin = (entry: Begun): Promise<void> => {
        const { machine: on, inherited } = entry;
        if (inherited !== null) return on.resume(inherited);
        if (asked[0] === "journey") return on.resume(asked[1] as string);
        return on.start({
          path: asked[1] as string,
          scope: { kind: asked[2] as string, id: asked[3] as string },
        });
      };
      const last = begun.current;
      if (last !== null && last.machine === machine && last.key === startKey) {
        last.live = true;
        if (last.skipped) {
          last.skipped = false;
          last.settled = begin(last);
        }
        return tearDown(last);
      }
      const entry: Begun = {
        machine,
        key: startKey,
        live: true,
        skipped: false,
        previous: last !== null && last.key === startKey ? last : null,
        inherited: null,
        settled: Promise.resolve(),
      };
      begun.current = entry;
      entry.settled = afterPrevious(entry, () => begun.current === entry, begin);
      return tearDown(entry);
    }, [machine, startKey]);

    useEffect(() => {
      if (background === undefined) return undefined;
      return background(
        () => machine.pausePolling(),
        () => machine.resumePolling(),
      );
    }, [machine]);

    return useMemo(() => {
      const handle: JourneyHandle = {
        status: snapshot.status,
        answer: snapshot.answer,
        findings: [...snapshot.findings],
        blocked: snapshot.blocked,
        submit(outcome) {
          const from = machine.getSnapshot();
          const sent = machine.submit(outcome, store.collect());
          // A submit the core sent clears every secret question of the visit
          // it was made from, taken or refused; one it ignored or refused
          // before the transport, as on a blocked screen, leaves what the
          // visitor typed. What is entered on a screen reached meanwhile, by
          // this submit's own answer or by another Journey, is not its own.
          if (!from.pending && machine.getSnapshot().pending) {
            const place = placeOf(from, true);
            void sent.then(() => store.clearSecrets(place));
          }
        },
        back() {
          void machine.back();
        },
        setResponse(key, value) {
          store.setResponse(key, value);
        },
      };
      internals.set(handle, { machine, snapshot, store, components: merged });
      return handle;
    }, [snapshot, machine, store, merged]);
  };
}
