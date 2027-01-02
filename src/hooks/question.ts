// A question's own hook, `useQuestion` (ADR-0001, Decisions 8 and 11, and the
// Note of 2026-12-31 on the question hook), shared by both bindings: the
// elements drawn through the registry hold their values with it, and a host
// that lays a screen out itself calls it for each question it draws.
//
// What the visitor types into a secret question is held here and nowhere
// else. It belongs to one question at one place: the state machine it was
// typed on, the visit to the Journey's screen, and the key. A host's component
// can stay mounted while any of these changes under it, and React may draw
// nothing in between for a question it hides, or draw the change before it
// comes to a clear. So the store clears the value as the machine moves
// (`responses.ts`) and as `useJourney` builds another (`use-journey.ts`), and
// what is held names what it was typed at: a render at anything else starts
// afresh before it answers. Nothing here logs.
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
// double effect, whose second run registers the hook again). There, a question
// unmounted while a `Suspense` hid it stays registered from that commit until
// React runs the commit's passive effects, and a submit made in between still
// reads it: code in the commit can make one, and so can a visitor's own click
// or key press just after it. A busy page makes that time longer.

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
  /** `absences` of the key when the value was set; always 0 where the question is not secret. */
  readonly absences: number;
  readonly value: unknown;
}

/**
 * Holds one question of the screen `handle` draws, for a host that lays the
 * screen out itself: `value`, what the visitor has entered or else what the
 * server presented, and `setValue`, which records what the visitor enters.
 * `handle` is the object `useJourney` answered, not a copy of it, and
 * `element` is an element of its answer.
 *
 * What is typed into a `secret_question` is held by this hook alone, and is
 * sent in a submit made while the hook is mounted for it, hidden by a
 * `Suspense` or an `Activity` or not. It is cleared after a submit the
 * transport was called for, when the Journey leaves the screen or takes an
 * answer that no longer holds the question, and when the hook unmounts. A
 * change of `polling`, `sets`, `drafts` or the types drawn restarts the
 * Journey and clears it too. What is typed after that into a question still
 * drawn from an older handle is not cleared by a later such change, and a
 * submit through that handle sends it. A secret question's `setValue` is a new
 * function on each visit to the screen, and one kept after the screen or the
 * component is gone records nothing; another question's still records under its
 * key, which can reach a later question of that key, a secret one included.
 * Keeping `value` out of the host's own logs and state is the host's.
 *
 * Each clear has limits, and until it comes a submit can still send the secret,
 * to the Journey it was typed for. A change the host makes clears nothing until
 * React has applied it, and one of `journey` or `start` not until React runs
 * the effect that asks for the other Journey. A submit the host's own code
 * makes while React applies an update, or just as a submit settles, can come
 * before the clear. Before React 19.2, a question removed while a `Suspense`
 * hides it keeps its secret, and its `setValue` still records, until React runs
 * the passive effects of the commit that removed it, and a visitor's own click
 * or key press can land before then.
 * The Note of 2026-12-31 on the question hook, in ADR-0001, lists the limits.
 *
 * Mounted twice for one question, both hold one value; one mounted later takes
 * a secret the first holds as its effects run. For an element that is not a
 * question, `value` is undefined and `setValue` does nothing.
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

  const absences = secret && key !== null ? store.absences(key) : 0;

  const afresh = (): Held => ({
    store,
    place,
    key,
    secret,
    absences,
    value: key === null ? undefined : store.initial(element),
  });
  const [state, setState] = useState(afresh);
  let held = state;
  if (
    held.store !== store ||
    held.place !== place ||
    held.key !== key ||
    held.secret !== secret ||
    (held.value !== undefined && held.absences !== absences)
  ) {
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
        const absences = secret ? store.absences(key) : 0;
        // The same value again is the same state, so React draws nothing for
        // it: a component may set its value on every render and still settle.
        setState((was) =>
          was.store === store &&
          was.place === place &&
          was.key === key &&
          was.secret === secret &&
          was.absences === absences &&
          Object.is(was.value, next)
            ? was
            : { store, place, key, secret, absences, value: next },
        );
      },
      clear() {
        const held = typed !== undefined;
        typed = undefined;
        // By the time React is told, this hook may be another screen's.
        return () => {
          if (held && field.current === mounted) mounted.write(typed);
        };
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
      // or another screen reaches no question. The store hears of it all the
      // same, and drops the responses typed on a screen no longer drawn.
      const own = field.current;
      store.typeSecret(key, own?.place === visit ? own : null, next);
    },
    [store, visit, key, secret],
  );

  return { value, setValue };
}
