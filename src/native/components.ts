// The React Native binding's default components: one unstyled component per
// riddler element type it draws (ADR-0001, Decisions 6 and 8, and the Note
// of 2026-12-11 on the DOM components).
//
// Each draws React Native's own primitives - `Text`, `Image`, `View` and
// `Pressable` - with `accessibilityRole`, `accessibilityLabel` and
// `accessibilityState` where the element calls for them. An
// `accessible_label` is the `accessibilityLabel` of what a visitor reaches,
// an `accessible_description` its `accessibilityHint`. Nothing is styled but
// a `row`, which lays its elements out side by side with its `align` and
// `justify`, and a row's element, which takes its `weight` as `flex`: React
// Native has no stylesheet to leave that to.
//
// The findings that name an element are drawn beside it, inside one `View`
// with it; a finding shows its `authorMessage` where it has one, else its
// `message`. A default that draws nothing for its element - an image or a
// link whose URL is not drawn, a heading with no text, a button whose
// outcome the screen does not offer - draws that element's findings alone.
//
// A link is followed through `Linking`, and only to a URL the shared rule
// draws (`linkTarget`). The question types are not drawn here yet: an
// element of one of them is one this binding does not draw, and its screen
// takes the fallback.
//
// A default is a function of its own element's `ElementProps`, so a host
// reads one back out of `defaultComponents` and wraps it with no cast.

import { createElement, type ReactElement, type ReactNode, useContext } from "react";
import { Image, Linking, Pressable, Text, View } from "react-native";
import type { RiddlerElement } from "../core/elements.generated.js";
import type { JourneyFinding } from "../core/envelope.js";
import { DrawingContext } from "../hooks/drawing.js";
import { findingText, present } from "../hooks/screen.js";
import type { ElementProps, RiddlerElementOf } from "../hooks/types.js";
import { imageSource, linkTarget } from "../hooks/urls.js";

type Props<T extends keyof typeof defaultComponents> = ElementProps<RiddlerElementOf<T>>;

/** A primitive drawn with `props`, every `undefined` or `null` prop left off. */
function el(type: unknown, props: Record<string, unknown>, ...children: ReactNode[]): ReactElement {
  const drawn: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    if (value !== undefined && value !== null) drawn[name] = value;
  }
  return createElement(type as string, drawn, ...children);
}

/** A row's element's weight as `flex`: a number above zero; nothing otherwise. */
function weighted(element: { weight?: unknown }): { flex: number } | undefined {
  const { weight } = element;
  return typeof weight === "number" && weight > 0 ? { flex: weight } : undefined;
}

/** The accessibility props an element's `accessible_label` and `accessible_description` give. */
function accessible(element: { accessible_label?: unknown; accessible_description?: unknown }) {
  return {
    accessibilityLabel: present(element.accessible_label),
    accessibilityHint: present(element.accessible_description),
  };
}

/** Each finding as its own `Text`; `role` is set for the screen's own. */
export function findingList(findings: readonly JourneyFinding[], role?: string): ReactNode[] {
  return findings.map((finding, index) =>
    el(Text, { key: `finding-${index + 1}`, accessibilityRole: role }, findingText(finding)),
  );
}

/**
 * An element's own primitive with its findings beside it. With findings,
 * both sit in one `View`, which takes the element's weight; without, the
 * primitive takes it.
 */
function withFindings(
  type: unknown,
  props: Record<string, unknown>,
  element: { weight?: unknown },
  findings: readonly JourneyFinding[],
  ...children: ReactNode[]
): ReactElement {
  const flex = weighted(element);
  if (findings.length === 0) {
    const style = props.style === undefined ? flex : [props.style, flex];
    return el(type, { ...props, style }, ...children);
  }
  return el(View, { style: flex }, el(type, props, ...children), ...findingList(findings));
}

/** An element a default does not draw keeps its findings, drawn in its place. */
function findingsAlone(element: { weight?: unknown }, findings: readonly JourneyFinding[]) {
  return findings.length === 0
    ? null
    : el(View, { style: weighted(element) }, ...findingList(findings));
}

function DefaultHeading(props: Props<"heading">): ReactNode {
  const { element, findings } = props;
  const text = present(element.text);
  const { level } = element;
  if (text === null || !Number.isInteger(level) || level < 1 || level > 6) {
    return findingsAlone(element, findings);
  }
  return withFindings(
    Text,
    { accessibilityRole: "header", ...accessible(element) },
    element,
    findings,
    text,
  );
}

function DefaultText(props: Props<"text">): ReactNode {
  const { element, findings } = props;
  return withFindings(
    Text,
    { accessibilityHint: present(element.accessible_description) },
    element,
    findings,
    typeof element.text === "string" ? element.text : null,
  );
}

function DefaultImage(props: Props<"image">): ReactNode {
  const { baseUrl } = useContext(DrawingContext);
  const { element, findings } = props;
  const src = imageSource(element.src, baseUrl);
  if (src === null) return findingsAlone(element, findings);
  const { accessibilityLabel, accessibilityHint } = accessible(element);
  return withFindings(
    Image,
    {
      source: { uri: src },
      accessibilityRole: "image",
      accessibilityLabel: accessibilityLabel ?? present(element.alt),
      accessibilityHint,
    },
    element,
    findings,
  );
}

function DefaultDivider(props: Props<"divider">): ReactNode {
  const { element, findings } = props;
  return withFindings(View, accessible(element), element, findings);
}

function DefaultLink(props: Props<"link">): ReactNode {
  const { baseUrl } = useContext(DrawingContext);
  const { element, findings } = props;
  const href = linkTarget(element.href, baseUrl);
  const label = present(element.label);
  if (href === null || label === null) return findingsAlone(element, findings);
  return withFindings(
    Pressable,
    {
      accessibilityRole: "link",
      ...accessible(element),
      onPress: () => {
        Linking.openURL(href).catch(() => undefined);
      },
    },
    element,
    findings,
    el(Text, {}, label),
  );
}

function DefaultButton(props: Props<"button">): ReactNode {
  const { outcomes } = useContext(DrawingContext);
  const { element, findings, blocked, press } = props;
  const { outcome } = element;
  if (typeof outcome !== "string" || (outcomes !== null && !outcomes.includes(outcome))) {
    return findingsAlone(element, findings);
  }
  return withFindings(
    Pressable,
    {
      accessibilityRole: "button",
      ...accessible(element),
      accessibilityState: { disabled: blocked },
      disabled: blocked,
      onPress: () => press(),
    },
    element,
    findings,
    el(Text, {}, element.label),
  );
}

function DefaultGroup(props: Props<"group">): ReactNode {
  const { element, findings, children } = props;
  const title = present(element.title);
  return withFindings(
    View,
    accessible(element),
    element,
    findings,
    title === null ? null : el(Text, { accessibilityRole: "header" }, title),
    children,
  );
}

const rowAlign = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" };
const rowJustify = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  space_between: "space-between",
};

function DefaultRow(props: Props<"row">): ReactNode {
  const { element, findings, children } = props;
  const { align, justify } = element;
  return withFindings(
    View,
    {
      ...accessible(element),
      style: {
        flexDirection: "row",
        alignItems:
          typeof align === "string" && Object.hasOwn(rowAlign, align) ? rowAlign[align] : undefined,
        justifyContent:
          typeof justify === "string" && Object.hasOwn(rowJustify, justify)
            ? rowJustify[justify]
            : undefined,
      },
    },
    element,
    findings,
    children,
  );
}

/**
 * The components this binding draws riddler's element types with: every
 * type but the questions, which are not drawn here yet. Each is a function
 * of its own element's `ElementProps`, so a host reads one back out,
 * `defaultComponents.text` say, and draws or wraps it with no cast;
 * `components` passed to `useJourney` or `Journey` are merged over them, and
 * any of them may be replaced.
 */
export const defaultComponents: {
  readonly [T in "heading" | "text" | "image" | "divider" | "link" | "button" | "group" | "row"]: (
    props: ElementProps<Extract<RiddlerElement, { type: T }>>,
  ) => ReactNode;
} = Object.freeze({
  heading: DefaultHeading,
  text: DefaultText,
  image: DefaultImage,
  divider: DefaultDivider,
  link: DefaultLink,
  button: DefaultButton,
  group: DefaultGroup,
  row: DefaultRow,
});
