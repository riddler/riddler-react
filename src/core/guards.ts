// The hand-written guards an answer passes before the machine draws it, and
// the walk that finds what the client cannot draw (ADR-0001, Decisions 7 and
// 10).
//
// The guards check the envelope - that an answer is one of the three, with
// the fields each requires, and that a payload carries a `journey`, an
// `answer` and a `findings` list - and each element's `type`, which must be a
// string, at any depth of a `group` or a `row`. The rest of an element is
// trusted to the server: the fields of an element of a known type are not
// checked here, with one exception, the secret rule's (ADR-0001, Decision
// 11): a `secret_question` carrying a `value`, at any depth, fails the guards,
// so a secret the server should never have sent is never drawn. Each guard
// answers true or false and never throws, whatever it is handed; nothing here
// compiles a schema or builds a function.
//
// It is internal to the core: the entry point does not export it.

import type { JourneyElement } from "./elements.generated.js";
import type { JourneyAnswer, JourneyPayload } from "./envelope.js";

/** The two element types that hold elements of their own. */
const containers: ReadonlySet<string> = new Set(["group", "row"]);

/** True when `value` is a `JourneyAnswer` the client can draw from. */
export function isAnswer(value: unknown): value is JourneyAnswer {
  if (!isObject(value)) return false;
  switch (value.__typename) {
    case "JourneyScreen":
      return isScreen(value);
    case "JourneyWaiting":
      return isNullable(value.reason, "string") && isNullable(value.retryAfterMs, "number");
    case "JourneyDone":
      return true;
    default:
      return false;
  }
}

/** True when `value` is a `JourneyPayload`: a journey, findings, and an answer or null. */
export function isPayload(value: unknown): value is JourneyPayload {
  if (!isObject(value)) return false;
  const { journey, answer, findings } = value;
  if (typeof journey !== "string") return false;
  if (!Array.isArray(findings) || !findings.every(isFinding)) return false;
  return answer === null || isAnswer(answer);
}

/** True when every element in `value` has a string `type`, at any depth of a group or a row. */
export function areElements(value: unknown): value is JourneyElement[] {
  if (!Array.isArray(value)) return false;
  for (const element of value) {
    if (!isObject(element) || typeof element.type !== "string") return false;
    if (containers.has(element.type) && !areElements(element.elements)) return false;
  }
  return true;
}

/**
 * True when a `secret_question` in `elements`, at any depth of a `group` or a
 * `row`, carries a `value`. A presented secret question carries `held` and
 * never a value; `elements` has passed `areElements`.
 */
export function carriesSecretValue(elements: readonly JourneyElement[]): boolean {
  for (const element of elements) {
    if (element.type === "secret_question" && "value" in element) return true;
    if (
      containers.has(element.type) &&
      carriesSecretValue((element as { elements: JourneyElement[] }).elements)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Every element in `elements` whose type `draws` does not hold, at any depth
 * of a `group` or a `row` the client draws. An element is marked by itself,
 * the object the answer carries, since an element of an unknown type need
 * carry no key. A container the client does not draw is marked and not
 * entered: nothing inside it is drawn.
 */
export function undrawnElements(
  elements: readonly JourneyElement[],
  draws: ReadonlySet<string>,
): ReadonlySet<JourneyElement> {
  const undrawn = new Set<JourneyElement>();
  const walk = (list: readonly JourneyElement[]): void => {
    for (const element of list) {
      if (!draws.has(element.type)) {
        undrawn.add(element);
      } else if (containers.has(element.type)) {
        walk((element as { elements: JourneyElement[] }).elements);
      }
    }
  };
  walk(elements);
  return undrawn;
}

function isScreen(value: Record<string, unknown>): boolean {
  const { screen, elements, moves, progress, hash } = value;
  if (!isObject(screen) || typeof screen.key !== "string") return false;
  if (!isNullable(screen.title, "string")) return false;
  if (!areElements(elements) || carriesSecretValue(elements)) return false;
  if (!isObject(moves) || typeof moves.back !== "boolean") return false;
  if (!Array.isArray(moves.outcomes) || !moves.outcomes.every((o) => typeof o === "string")) {
    return false;
  }
  if (progress !== null && progress !== undefined) {
    if (!isObject(progress)) return false;
    if (typeof progress.step !== "number" || typeof progress.of !== "number") return false;
  }
  return isNullable(hash, "string");
}

function isFinding(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    isNullable(value.elementKey, "string")
  );
}

/** True for null, an absent field, or a value of `kind`. */
function isNullable(value: unknown, kind: "string" | "number"): boolean {
  return value === null || value === undefined || typeof value === kind;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
