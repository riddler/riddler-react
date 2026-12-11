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

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  createJourneyMachine,
  type JourneyMachine,
  type JourneySnapshot,
} from "../core/journey.js";
import type { JourneyTransport } from "../core/transport.js";
import { createResponseStore, type ResponseStore } from "./responses.js";
import type { ComponentMap, JourneyHandle, UseJourneyOptions } from "./types.js";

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
  readonly components: ComponentMap;
}

const internals = new WeakMap<JourneyHandle, JourneyInternals>();

/** The start or resume one machine was asked for, as the next machine built for the same Journey reads it. */
interface Begun {
  readonly machine: JourneyMachine;
  readonly key: string;
  /** False while the effect that asked for it is torn down. */
  live: boolean;
  /** Settles once its start or resume, and every one it waited for, has settled. */
  settled: Promise<void>;
  /** The Journey it holds, or else the one the machine before it held. */
  journey(): string | null;
}

/** The machine, the snapshot, the store and the registry behind a handle `useJourney` answered. */
export function internalsOf(handle: JourneyHandle): JourneyInternals | undefined {
  return internals.get(handle);
}

/** The registry: the binding's defaults with the host's components merged over them. */
export function registry(defaults: ComponentMap, components?: ComponentMap): ComponentMap {
  return Object.freeze({ ...defaults, ...components });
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

/** Builds a binding's `useJourney` over its default components. */
export function createUseJourney(
  defaults: ComponentMap,
  background?: BackgroundWatch,
): (options: UseJourneyOptions) => JourneyHandle {
  return function useJourney(options: UseJourneyOptions): JourneyHandle {
    const { transport, journey, start, components, sets, drafts } = options;
    const merged = useMemo(() => registry(defaults, components), [components]);
    const latestTransport = useRef(transport);
    latestTransport.current = transport;
    const forwarded = useMemo(() => following(latestTransport), []);
    // The machine is built again only when what it was built from changes:
    // the set names, in the host's order, the types drawn or the draft
    // setting. A host's transport or components passed inline on every
    // render build none.
    const setsKey = JSON.stringify(sets ?? []);
    const drawsKey = JSON.stringify(Object.keys(merged).sort());
    const machine = useMemo(
      () =>
        createJourneyMachine({
          transport: forwarded,
          sets: JSON.parse(setsKey) as string[],
          draws: JSON.parse(drawsKey) as string[],
          drafts: drafts === true,
        }),
      [forwarded, setsKey, drawsKey, drafts],
    );
    const store = useMemo(() => createResponseStore(machine, drafts === true), [machine, drafts]);
    const snapshot = useSyncExternalStore(
      machine.subscribe,
      machine.getSnapshot,
      machine.getSnapshot,
    );

    // One start or resume per machine and per Journey asked for, so a
    // development double effect starts no second Journey. A machine built
    // again for the same Journey asked for - the host changed its sets, its
    // components' types or its draft setting - first waits for the last
    // machine's start or resume to settle, then resumes the Journey that one
    // holds, so a start still in flight at the rebuild is never sent twice;
    // only where the last start failed and holds no Journey does it start
    // again.
    const begun = useRef<Begun | null>(null);
    const startKey =
      journey !== undefined
        ? JSON.stringify(["journey", journey])
        : start !== undefined
          ? JSON.stringify(["start", start.path, start.scope.kind, start.scope.id])
          : null;
    useEffect(() => {
      if (startKey === null) return undefined;
      const last = begun.current;
      if (last !== null && last.machine === machine && last.key === startKey) {
        last.live = true;
        return () => {
          last.live = false;
        };
      }
      const previous = last !== null && last.key === startKey ? last : null;
      const entry: Begun = {
        machine,
        key: startKey,
        live: true,
        settled: Promise.resolve(),
        journey: () => machine.getSnapshot().journey ?? previous?.journey() ?? null,
      };
      begun.current = entry;
      const asked = JSON.parse(startKey) as [string, ...string[]];
      const begin = (): Promise<void> => {
        const held = previous?.journey() ?? null;
        if (held !== null) return machine.resume(held);
        if (asked[0] === "journey") return machine.resume(asked[1] as string);
        return machine.start({
          path: asked[1] as string,
          scope: { kind: asked[2] as string, id: asked[3] as string },
        });
      };
      entry.settled =
        previous === null
          ? begin()
          : previous.settled.then(() =>
              entry.live && begun.current === entry ? begin() : undefined,
            );
      return () => {
        entry.live = false;
      };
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
          const before = machine.getSnapshot().pending;
          const sent = machine.submit(outcome, store.collect());
          // A submit the core sent clears every secret question, taken or
          // refused; one it ignored or refused before the transport, as on a
          // blocked screen, leaves what the visitor typed.
          if (!before && machine.getSnapshot().pending) {
            void sent.then(() => store.clearSecrets());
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
