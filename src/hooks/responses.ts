// What the visitor has typed, held outside the core's snapshot (ADR-0001,
// Decisions 8, 11 and 12).
//
// Each question drawn through the registry has a hook of its own,
// `useQuestion`, which holds what the visitor types into it in React state.
// The store beside it is one per Journey and is never React state: it keeps
// the responses of the questions that are not secret, so that a host which
// calls `setResponse` without drawing the question still has its response
// sent, and it knows which question hook is mounted under which key, so that
// a submit can ask each one for its value.
//
// A secret question's value is held by that question's hook and nowhere
// else. `setResponse` with a secret question's key hands the value to the
// hook and keeps nothing; the store reads it back only to build a submit's
// responses, and a draft is built from the store's own responses, which never
// hold one. After a submit is sent, every secret question's hook is cleared,
// whether the server took the submit or refused it. Nothing here logs.
//
// It is internal to the bindings: no entry point exports it.

import { useCallback, useEffect, useRef, useState } from "react";
import type { JourneyElement } from "../core/elements.generated.js";
import type { JourneyMachine } from "../core/journey.js";
import type { Responses } from "../core/transport.js";

/** riddler's element types that take no response. */
const notQuestions: ReadonlySet<string> = new Set([
  "heading",
  "text",
  "image",
  "divider",
  "link",
  "button",
  "group",
  "row",
]);

const secretType = "secret_question";

/**
 * The key a question's response is held under, or null for an element that
 * is not a question: one of riddler's types that takes no response, or an
 * element with no string key. A host's own type with a key is a question.
 */
export function questionKey(element: JourneyElement): string | null {
  const { type, key } = element as { type?: unknown; key?: unknown };
  if (typeof key !== "string" || typeof type !== "string" || notQuestions.has(type)) return null;
  return key;
}

/** True for a `secret_question`. */
export function isSecret(element: JourneyElement): boolean {
  return (element as { type?: unknown }).type === secretType;
}

/** One mounted question hook, as the store sees it. */
interface Field {
  readonly secret: boolean;
  read(): unknown;
  write(value: unknown): void;
}

/** Every question on `elements`, at any depth, by key. */
function questionsOn(elements: readonly unknown[]): Map<string, JourneyElement> {
  const found = new Map<string, JourneyElement>();
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const element of list) {
      if (typeof element !== "object" || element === null) continue;
      const key = questionKey(element as JourneyElement);
      if (key !== null && !found.has(key)) found.set(key, element as JourneyElement);
      walk((element as { elements?: unknown }).elements);
    }
  };
  walk(elements);
  return found;
}

export interface ResponseStore {
  /** The value a question hook starts with: the response held for it, or the value presented. */
  initial(element: JourneyElement): unknown;
  /** Mounts a question hook under `key`; answers the function that unmounts it. */
  attach(key: string, field: Field): () => void;
  /**
   * Records `value` for the question `key` on the drawn screen: a secret
   * question's in its hook alone, any other's here too. A key no question
   * on the drawn screen holds is dropped.
   */
  setResponse(key: string, value: unknown): void;
  /** The responses of every question on the drawn screen, at any depth, secret questions included. */
  collect(): Responses;
  /** Clears what every mounted secret question's hook holds. */
  clearSecrets(): void;
}

/** Builds the store for one Journey's machine. */
export function createResponseStore(machine: JourneyMachine, drafts: boolean): ResponseStore {
  const values = new Map<string, unknown>();
  const fields = new Map<string, Field>();
  // The screen the responses were typed on. A response is the screen's: when
  // another screen is drawn, the responses held for the last one are
  // dropped, and a draft's answer, which keeps the screen's key, keeps them.
  let screen: string | null = null;

  /** The drawn screen's questions, by key; the responses dropped first when the screen changed. */
  function drawn(): Map<string, JourneyElement> {
    const { answer } = machine.getSnapshot();
    const isScreen = answer !== null && answer.__typename === "JourneyScreen";
    const key = isScreen ? ((answer.screen as { key?: unknown } | null)?.key ?? null) : null;
    const current = typeof key === "string" ? key : null;
    if (current !== screen) {
      screen = current;
      values.clear();
    }
    return isScreen && Array.isArray(answer.elements) ? questionsOn(answer.elements) : new Map();
  }

  /** The responses that may go into a draft: never a secret question's. */
  function open(questions: Map<string, JourneyElement>): Responses {
    const body: Responses = {};
    for (const [key, value] of values) {
      const element = questions.get(key);
      if (element !== undefined && !isSecret(element)) body[key] = value;
    }
    return body;
  }

  return {
    initial(element) {
      if (isSecret(element)) return undefined;
      const key = questionKey(element);
      drawn();
      if (key !== null && values.has(key)) return values.get(key);
      return (element as { value?: unknown }).value;
    },

    attach(key, field) {
      fields.set(key, field);
      return () => {
        if (fields.get(key) === field) fields.delete(key);
      };
    },

    setResponse(key, value) {
      const questions = drawn();
      const element = questions.get(key);
      const field = fields.get(key);
      // A response is a question's on the drawn screen. A key no question
      // there holds is dropped, so nothing set for a screen not yet drawn, a
      // secret question's above all, is kept here.
      if (element === undefined) return;
      if (isSecret(element)) {
        // A secret question's value reaches its own hook and nothing else.
        if (field?.secret === true) field.write(value);
        return;
      }
      values.set(key, value);
      if (field !== undefined && !field.secret) field.write(value);
      if (drafts) void machine.draft(open(questions));
    },

    collect() {
      const questions = drawn();
      const responses: Responses = {};
      for (const [key, element] of questions) {
        const field = fields.get(key);
        if (isSecret(element)) {
          const typed = field?.secret === true ? field.read() : undefined;
          if (typed !== undefined) responses[key] = typed;
          continue;
        }
        const value = values.has(key) ? values.get(key) : (element as { value?: unknown }).value;
        if (value !== undefined) responses[key] = value;
      }
      return responses;
    },

    clearSecrets() {
      for (const field of fields.values()) {
        if (field.secret) field.write(undefined);
      }
    },
  };
}

/**
 * A question's own hook: what the visitor has typed into `element`, held in
 * React state, and the function that records a new value. For an element
 * that is not a question, the value is undefined and the function does
 * nothing.
 */
export function useQuestion(
  store: ResponseStore,
  element: JourneyElement,
): { value: unknown; setValue(value: unknown): void } {
  const key = questionKey(element);
  const secret = isSecret(element);
  const [value, setState] = useState<unknown>(() =>
    key === null ? undefined : store.initial(element),
  );
  const held = useRef(value);

  useEffect(() => {
    if (key === null) return undefined;
    return store.attach(key, {
      secret,
      read: () => held.current,
      write(next) {
        held.current = next;
        setState(() => next);
      },
    });
  }, [store, key, secret]);

  const setValue = useCallback(
    (next: unknown) => {
      if (key !== null) store.setResponse(key, next);
    },
    [store, key],
  );

  return { value: key === null ? undefined : value, setValue };
}
