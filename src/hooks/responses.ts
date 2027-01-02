// What the visitor has typed, held outside the core's snapshot (ADR-0001,
// Decisions 8, 11 and 12, and the Note of 2026-12-31 on the question hook).
//
// Each question has a hook of its own, `useQuestion` (`question.ts`), which
// holds what the visitor types into it. The store beside it is one per
// Journey and is never React state: it keeps the responses of the questions
// that are not secret, so that a host which calls `setResponse` without
// drawing the question still has its response sent, and it knows which
// question hooks are mounted under which key, so that a submit can ask them
// for their value.
//
// A secret question's value is held by that question's hook and nowhere
// else. `setResponse` with a secret question's key hands the value to the
// hook and keeps nothing; the store reads it back only to build a submit's
// responses, and a draft is built from the store's own responses, which never
// hold one. After a submit is sent, the hooks of the secret questions at the
// visit it was made from are cleared, whether the server took the submit or
// refused it. Nothing here logs.
//
// A secret question's hook is registered with the visit to the screen it was
// drawn at (`placeOf` in `src/core/journey.ts`), and is read and written only
// while the machine is still there. It is cleared in the step in which the
// machine leaves the screen, or takes an answer that no longer holds the
// question as a secret one. None of this waits for React to draw anything: a
// question that a `Suspense` or an `Activity` hides may not render until the
// question is back on the screen. And it is cleared once more, in the commit
// in which `useJourney` answers with another store (`end`); what is typed into
// it after that, from a handle the host kept, no later rebuild clears.
//
// It is internal to the bindings: no entry point exports it.

import type { JourneyElement } from "../core/elements.generated.js";
import { type JourneyMachine, placeOf, whenAnswered } from "../core/journey.js";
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
export interface Field {
  readonly secret: boolean;
  /** Where the question was drawn (`placeOf`). */
  readonly place: string | null;
  read(): unknown;
  write(value: unknown): void;
  /**
   * Empties it: `read` answers undefined from here on. Answers the function
   * that has React draw it empty, which a host's component may throw out of.
   */
  clear(): () => void;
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
  /**
   * How many times what was typed into the secret question `key` was ended: by
   * an answer that held no such question, by leaving the screen drawn, and by
   * the store's own end. What was typed before the last of them is gone,
   * whether or not React has come to the clear yet.
   */
  absences(key: string): number;
  /** Registers a mounted question hook under `key`; registering it twice changes nothing. */
  attach(key: string, field: Field): void;
  /** Unregisters it: nothing reads or writes it after. */
  detach(key: string, field: Field): void;
  /**
   * Records what was typed into the secret question `key` through `from`, in
   * every hook mounted for it; dropped where `from` is null or no longer
   * mounted, or the machine has left the place it was drawn at. Any call drops
   * the responses typed on the last screen where another, or none, is drawn.
   */
  typeSecret(key: string, from: Field | null, value: unknown): void;
  /** Hands what one hook mounted for the secret question `key` holds to the others. */
  shareSecret(key: string): void;
  /**
   * Records `value` for the question `key` on the drawn screen: a secret
   * question's in its hook alone, any other's here too. A key no question
   * on the drawn screen holds is dropped.
   */
  setResponse(key: string, value: unknown): void;
  /** The responses of every question on the drawn screen, at any depth, secret questions included. */
  collect(): Responses;
  /** Clears what the hooks of the secret questions drawn at `place` hold. */
  clearSecrets(place: string | null): void;
  /**
   * Empties every secret question's hook, as the machine leaving the screen
   * does, for a store `useJourney` no longer answers with. Answers what has
   * React draw them empty, which an insertion effect may not do itself.
   */
  end(): (() => void)[];
}

/** Builds the store for one Journey's machine. */
export function createResponseStore(machine: JourneyMachine, drafts: boolean): ResponseStore {
  const values = new Map<string, unknown>();
  const fields = new Map<string, Set<Field>>();
  // How many times the screen drawn was left, the store's end included, and how
  // many answers that stayed on it held no secret question of a key, by key.
  let departures = 0;
  const absences = new Map<string, number>();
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

  /**
   * The hooks mounted for the question `key`, secret ones or the others; the
   * secret ones only where they were drawn at the visit the machine is on.
   */
  function mounted(key: string, secret: boolean): Field[] {
    const place = placeOf(machine.getSnapshot(), secret);
    return [...(fields.get(key) ?? [])].filter(
      (field) => field.secret === secret && (!secret || field.place === place),
    );
  }

  /** What the hooks mounted for the secret question `key` hold; undefined where none holds a value. */
  function typedSecret(key: string): unknown {
    return mounted(key, true)
      .map((field) => field.read())
      .find((value) => value !== undefined);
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

  function clearSecrets(place: string | null): void {
    const hooks = [...fields.values()].flatMap((held) => [...held]);
    const typed = hooks.filter((field) => field.secret && field.place === place);
    for (const draw of typed.map((field) => field.clear())) draw();
  }

  /**
   * Empties the secret questions an answer ends: every one where the machine
   * left the screen, or else each the drawn screen does not hold as a secret
   * question. Answers what has React draw them empty, for the machine to call
   * once its subscribers are told: by then a question of the last screen is
   * not drawn again only to be emptied, and a component that throws as it is
   * drawn empty stops no answer.
   */
  function clearEnded(left: boolean): (() => void)[] {
    const { answer } = machine.getSnapshot();
    const elements = answer?.__typename === "JourneyScreen" ? answer.elements : [];
    const questions = questionsOn(left ? [] : elements);
    if (left) departures += 1;
    const draws: (() => void)[] = [];
    for (const [key, held] of fields) {
      const element = questions.get(key);
      if (element !== undefined && isSecret(element)) continue;
      if (!left) absences.set(key, (absences.get(key) ?? 0) + 1);
      for (const field of held) {
        if (field.secret) draws.push(field.clear());
      }
    }
    return draws;
  }

  whenAnswered(machine, clearEnded);

  return {
    initial(element) {
      if (isSecret(element)) return undefined;
      const key = questionKey(element);
      drawn();
      if (key !== null && values.has(key)) return values.get(key);
      return (element as { value?: unknown }).value;
    },

    absences: (key) => departures + (absences.get(key) ?? 0),

    attach(key, field) {
      const held = fields.get(key) ?? new Set<Field>();
      fields.set(key, held.add(field));
    },

    detach(key, field) {
      fields.get(key)?.delete(field);
    },

    typeSecret(key, from, value) {
      const element = drawn().get(key);
      if (element === undefined || !isSecret(element)) return;
      const hooks = mounted(key, true);
      if (from === null || !hooks.includes(from)) return;
      for (const field of hooks) field.write(value);
    },

    shareSecret(key) {
      const typed = typedSecret(key);
      if (typed === undefined) return;
      for (const field of mounted(key, true)) {
        if (field.read() !== typed) field.write(typed);
      }
    },

    setResponse(key, value) {
      const questions = drawn();
      const element = questions.get(key);
      // A response is a question's on the drawn screen. A key no question
      // there holds is dropped, so nothing set for a screen not yet drawn, a
      // secret question's above all, is kept here.
      if (element === undefined) return;
      if (isSecret(element)) {
        // A secret question's value reaches its own hook and nothing else.
        for (const field of mounted(key, true)) field.write(value);
        return;
      }
      values.set(key, value);
      for (const field of mounted(key, false)) field.write(value);
      if (drafts) void machine.draft(open(questions));
    },

    collect() {
      const questions = drawn();
      const responses: Responses = {};
      for (const [key, element] of questions) {
        if (isSecret(element)) {
          const typed = typedSecret(key);
          if (typed !== undefined) responses[key] = typed;
          continue;
        }
        const value = values.has(key) ? values.get(key) : (element as { value?: unknown }).value;
        if (value !== undefined) responses[key] = value;
      }
      return responses;
    },

    clearSecrets,

    end: () => clearEnded(true),
  };
}
