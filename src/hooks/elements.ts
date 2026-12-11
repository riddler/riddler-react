// Drawing elements through the registry (ADR-0001, Decision 8), shared by
// both bindings' `Journey` components.
//
// Each element is drawn by the component the registry holds for its type,
// handed its `ElementProps`: a question's value from its own hook
// (`useQuestion`), a button's `press`, a group's or a row's children drawn
// through the registry in turn. An element whose type the registry does not
// hold is not drawn; the core has already marked its screen blocked, and its
// submit is refused before the transport, whatever a button does.
//
// It is internal to the bindings: no entry point exports it.

import { createElement, Fragment, type ReactNode, useCallback } from "react";
import type { JourneyElement } from "../core/elements.generated.js";
import type { JourneyFinding } from "../core/envelope.js";
import { useQuestion } from "./responses.js";
import type { ElementProps, JourneyHandle } from "./types.js";
import { internalsOf } from "./use-journey.js";

const noFindings: JourneyFinding[] = [];

/** `elements` drawn through `handle`'s registry, in the order given. */
export function ElementList(props: {
  handle: JourneyHandle;
  elements: readonly JourneyElement[];
}): ReactNode {
  const { handle, elements } = props;
  // Keyed by the drawn screen's key as well as the element's, so a question
  // on the next screen under the same key starts with a hook of its own and
  // nothing typed on the last screen, while a draft's answer, which keeps
  // the screen's key, keeps what the visitor typed.
  const screen = screenKeyOf(handle);
  return createElement(
    Fragment,
    null,
    ...elements.map((element, index) =>
      createElement(ElementView, { key: `${screen}/${keyFor(element, index)}`, handle, element }),
    ),
  );
}

/** The drawn screen's key, or an empty text where no screen with a key is drawn. */
function screenKeyOf(handle: JourneyHandle): string {
  const { answer } = handle;
  if (answer === null || answer.__typename !== "JourneyScreen") return "";
  const key = (answer.screen as { key?: unknown } | null)?.key;
  return typeof key === "string" ? JSON.stringify(key) : "";
}

/** One element drawn through `handle`'s registry, or nothing where the registry holds no component for its type. */
export function ElementView(props: { handle: JourneyHandle; element: JourneyElement }): ReactNode {
  const { handle, element } = props;
  const inner = internalsOf(handle);
  if (inner === undefined) throw new TypeError("the handle was not answered by useJourney");
  const { store, snapshot, components } = inner;
  const { value, setValue } = useQuestion(store, element);
  const { type, key, outcome, elements } = element as {
    type?: unknown;
    key?: unknown;
    outcome?: unknown;
    elements?: unknown;
  };
  const press = useCallback(() => {
    if (type === "button" && typeof outcome === "string") handle.submit(outcome);
  }, [handle, type, outcome]);
  const component =
    typeof type === "string" && Object.hasOwn(components, type) ? components[type] : undefined;
  if (component === undefined) return null;
  const container = (type === "group" || type === "row") && Array.isArray(elements);
  const elementProps: ElementProps = {
    element,
    blocked: snapshot.blocked,
    findings:
      typeof key === "string" ? [...(snapshot.elementFindings.get(key) ?? noFindings)] : noFindings,
    value,
    setValue,
    press,
    children: container
      ? createElement(ElementList, { handle, elements: elements as JourneyElement[] })
      : null,
  };
  return createElement(component, elementProps as unknown as ElementProps<never>);
}

function keyFor(element: JourneyElement, index: number): string {
  const { key } = element as { key?: unknown };
  return typeof key === "string" ? `key:${key}` : `at:${index}`;
}
