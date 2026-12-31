// A question's own hook, `useQuestion` (ADR-0001, Decisions 8 and 11, and the
// Note of 2026-12-31 on the question hook), shared by both bindings: the
// elements drawn through the registry hold their values with it, and a host
// that lays a screen out itself calls it for each question it draws.
//
// What the visitor types into a secret question is held here and nowhere
// else. It belongs to one question at one place: the state machine it was
// typed on, the Journey, the screen and the key. A host's component can stay
// mounted while any of these changes under it, so what is held names its
// place, and a render at another place starts afresh before it answers: no
// render sees the last place's value. A question React hides may render
// nothing in between, so the store also clears it as the machine leaves its
// screen (`responses.ts`). Nothing here logs.
//
// What this leans on in React, whose versions differ (the peer range opens at
// 18.2):
//
//   - An insertion effect runs, and is cleaned up, in the commit itself, and
//     neither a `Suspense` nor an `Activity` that hides the question cleans it
//     up. So a hidden question stays registered. But before 19.2, React runs
//     no insertion cleanup for a component unmounted while it was hidden.
//   - A passive effect is cleaned up on every unmount, a hidden one's
//     included, but a moment after the commit; and an `Activity` cleans it up
//     as it hides the question, which is no unmount.
//
// `Activity` arrived in 19.2 with the insertion cleanup mended. So where React
// has it, the insertion cleanup alone unregisters a hook; where it does not,
// the passive one does too, since there it means an unmount (or development's
// double effect, whose second run registers the hook again). There, a submit
// made inside the commit that unmounts a hidden question still reads it.

import * as React from "react";
import { useCallback, useEffect, useInsertionEffect, useRef, useState } from "react";
import type { JourneyElement } from "../core/elements.generated.js";
import { placeOf } from "../core/journey.js";
import { type Field, isSecret, questionKey, type ResponseStore } from "./responses.js";
import type { JourneyHandle } from "./types.js";
import { internalsOf } from "./use-journey.js";

/** True where this React has `Activity`; asked with `in`, which no bundler warns about. */
const hasActivity = "Activity" in React;

/** What one question holds, and the question it was typed into. */
interface Held {
  readonly store: ResponseStore;
  readonly place: string | null;
  readonly key: string | null;
  readonly secret: boolean;
  readonly value: unknown;
}

/**
 * Holds one question of the screen `handle` draws, for a host that lays the
 * screen out itself: `value`, what the visitor has entered or else what the
 * server presented, and `setValue`, which records what the visitor enters.
 * `handle` is the object `useJourney` answered, not a copy of it, and
 * `element` is an element of its answer.
 *
 * A `secret_question` is sent in a submit made while this hook is mounted for
 * it. What is typed into one is held by this hook alone. It is cleared after
 * a submit the transport was called for, and dropped when the hook unmounts,
 * when the Journey leaves the screen, when another Journey is drawn, and when
 * an option that restarts the Journey changes. A question that a `Suspense`
 * or an `Activity` hides is still mounted; before React 19.2, one unmounted
 * while hidden is let go just after that commit, not in it. Keeping `value` out of the host's
 * own logs and state is the host's.
 *
 * Mounted twice for one question, both hold one value. For an element that is
 * not a question, `value` is undefined and `setValue` does nothing.
 */
export function useQuestion(
  handle: JourneyHandle,
  element: JourneyElement,
): { value: unknown; setValue(value: unknown): void } {
  const inner = internalsOf(handle);
  if (inner === undefined) throw new TypeError("the handle was not answered by useJourney");
  const { store, snapshot } = inner;
  const key = questionKey(element);
  const secret = isSecret(element);
  const place = placeOf(snapshot, secret);

  const afresh = (): Held => ({
    store,
    place,
    key,
    secret,
    value: key === null ? undefined : store.initial(element),
  });
  const [state, setState] = useState(afresh);
  let held = state;
  if (held.store !== store || held.place !== place || held.key !== key || held.secret !== secret) {
    // Set while rendering, so React renders again before it draws anything;
    // an effect would clear it only after one render had answered it.
    held = afresh();
    setState(held);
  }

  // Registered, and unregistered, in the commit itself: a passive effect
  // would leave a moment after an unmount in which a submit could still read
  // what was typed.
  const { value } = held;
  const drawn = useRef(value);
  useInsertionEffect(() => {
    drawn.current = value;
  }, [value]);
  const field = useRef<Field | null>(null);
  useInsertionEffect(() => {
    if (key === null) return undefined;
    let typed = drawn.current;
    const mounted: Field = {
      secret,
      place,
      read: () => typed,
      write(next) {
        typed = next;
        // The same value again is the same state, so React draws nothing for
        // it: a component may set its value on every render and still settle.
        setState((was) =>
          was.store === store &&
          was.place === place &&
          was.key === key &&
          was.secret === secret &&
          Object.is(was.value, next)
            ? was
            : { store, place, key, secret, value: next },
        );
      },
    };
    field.current = mounted;
    store.attach(key, mounted);
    return () => {
      store.detach(key, mounted);
      field.current = null;
      typed = undefined;
    };
  }, [store, place, key, secret]);

  useEffect(() => {
    const mounted = field.current;
    if (key === null || mounted === null) return undefined;
    // Registered already, unless development's double effect undid it.
    store.attach(key, mounted);
    // A second hook mounted for a secret question starts empty; it takes the
    // first one's value once both are mounted, and never one that is leaving.
    if (secret && place !== null) store.shareSecret(key);
    // The unmount React runs no insertion cleanup for; see the top.
    return hasActivity ? undefined : () => store.detach(key, mounted);
  }, [store, place, key, secret]);

  // Only a secret question's setter is one visit's: another's stays the same
  // function from screen to screen.
  const visit = secret ? place : null;
  const setValue = useCallback(
    (next: unknown) => {
      if (key === null) return;
      if (!secret) {
        store.setResponse(key, next);
        return;
      }
      // Through this hook's own registration, so a call kept past an unmount
      // or another screen reaches no question.
      const own = field.current;
      if (own !== null && own.place === visit) store.typeSecret(key, own, next);
    },
    [store, visit, key, secret],
  );

  return { value, setValue };
}
