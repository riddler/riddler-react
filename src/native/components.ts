// The React Native binding's default components: one component per riddler
// element type it draws (ADR-0001, Decisions 6 and 8, and the Notes of
// 2026-12-11 on the DOM components and of 2026-12-31 on what the image and
// divider draw).
//
// Each draws React Native's own primitives - `Text`, `Image`, `View` and
// `Pressable` - with `accessibilityRole`, `accessibilityLabel` and
// `accessibilityState` where the element calls for them. An
// `accessible_label` is the `accessibilityLabel` of what a visitor reaches,
// an `accessible_description` its `accessibilityHint`. React Native has no
// stylesheet to leave a look to, so four things are styled, and nothing
// else: a `row` lays its elements out side by side with its `align` and
// `justify`; a row's element takes its `weight` as `flex`; an `image` takes
// the size its `size` names; and a `divider` is a hairline. Unstyled, neither
// has a height unless it is a row's element and the row stretches it, and a
// divider has no colour even then.
//
// The findings that name an element are drawn beside it, inside one `View`
// with it; a finding shows its `authorMessage` where it has one, else its
// `message`. A default that draws nothing for its element - an image or a
// link whose URL is not drawn, a heading with no text, a button whose
// outcome the screen does not offer - draws that element's findings alone.
//
// A link is followed through `Linking`, and only to a URL the shared rule
// draws (`linkTarget`).
//
// A question is its label as a `Text`, its control, its findings and its
// help, in one `View`. The control is named by the question's
// `accessible_label`, else its label, since React Native ties no `Text` to
// an input. A text question and a secret question are a `TextInput`, a
// boolean question a `Switch`, and a choice question a `Pressable` per
// option with the role `radio`, or `checkbox` under `select: "many"`. A
// date, a time and a datetime are typed as text in riddler's format; a
// datetime is shown and sent in the zone `datetime.ts` reads. A question is
// never disabled: on a blocked screen only a submit is.
//
// A secret question's input is filled from that question's own hook alone,
// never from the element the server presented, and is empty again after a
// submit, taken or refused, because the hook clears it. Nothing here logs.
//
// A default is a function of its own element's `ElementProps`, so a host
// reads one back out of `defaultComponents` and wraps it with no cast.

import { createElement, type ReactElement, type ReactNode, useContext } from "react";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import type { RiddlerElement } from "../core/elements.generated.js";
import type { JourneyFinding } from "../core/envelope.js";
import { instantFor, wallFor } from "../hooks/datetime.js";
import { DrawingContext } from "../hooks/drawing.js";
import { findingText, present } from "../hooks/screen.js";
import type { ElementProps, RiddlerComponents, RiddlerElementOf } from "../hooks/types.js";
import { imageSource, linkTarget } from "../hooks/urls.js";

type Props<T extends keyof RiddlerComponents> = ElementProps<RiddlerElementOf<T>>;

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

/** The style each of riddler's image sizes is drawn with. */
const imageSizes = {
  icon: { width: 24, height: 24 },
  avatar: { width: 48, height: 48 },
  small: { width: "100%", height: 120 },
  medium: { width: "100%", height: 200 },
  large: { width: "100%", height: 320 },
  banner: { width: "100%", aspectRatio: 3 },
};

/** The style an image's `size` names; `medium`'s where it names none of riddler's. */
function imageStyle(size: unknown): Record<string, unknown> {
  return typeof size === "string" && Object.hasOwn(imageSizes, size)
    ? imageSizes[size as keyof typeof imageSizes]
    : imageSizes.medium;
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
      // `contain` and `cover` are the fits riddler offers; any other is not
      // handed on, since React Native may not have a resize mode of its name.
      resizeMode: element.fit === "cover" ? "cover" : "contain",
      style: imageStyle(element.size),
      accessibilityRole: "image",
      accessibilityLabel: accessibilityLabel ?? present(element.alt),
      accessibilityHint,
    },
    element,
    findings,
  );
}

/** A grey midway between black and white, to show on a light and a dark background alike. */
const dividerColor = "#808080";

function DefaultDivider(props: Props<"divider">): ReactNode {
  const { element, findings } = props;
  return withFindings(
    View,
    {
      ...accessible(element),
      style: { width: "100%", height: StyleSheet.hairlineWidth, backgroundColor: dividerColor },
    },
    element,
    findings,
  );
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

/** The value a field shows: text or a number as text, else empty. */
function shown(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/** What names a question's control: its `accessible_label`, else its label. */
function controlName(element: { accessible_label?: unknown; label?: unknown }): string | undefined {
  return present(element.accessible_label) ?? present(element.label) ?? undefined;
}

/**
 * A question laid out: its label, its control, its findings beside it, what
 * `after` holds, and its help, in one `View` that takes the element's weight.
 */
function question(
  element: { label?: unknown; help?: unknown; weight?: unknown },
  findings: readonly JourneyFinding[],
  control: ReactNode,
  after: ReactNode = null,
): ReactElement {
  const label = typeof element.label === "string" ? element.label : null;
  const help = present(element.help);
  return el(
    View,
    { style: weighted(element) },
    label === null ? null : el(Text, {}, label),
    control,
    ...findingList(findings),
    after,
    help === null ? null : el(Text, {}, help),
  );
}

/**
 * The keyboard a text question's format asks for. The numeric formats take
 * `keyboardType` alone, since `inputMode` wins over it: on iOS every number
 * pad, `numeric` included, has no minus sign, so there they take the keyboard
 * of numbers and punctuation, and elsewhere `numeric`, which has one. Any
 * other format takes the default keyboard.
 */
function keyboardOf(format: unknown): { keyboardType?: string; inputMode?: string } {
  switch (format) {
    case "email":
      return { keyboardType: "email-address", inputMode: "email" };
    case "phone":
      return { keyboardType: "phone-pad", inputMode: "tel" };
    case "integer":
    case "number":
      return { keyboardType: Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric" };
    default:
      return {};
  }
}

function DefaultTextQuestion(props: Props<"text_question">): ReactNode {
  const { zone } = useContext(DrawingContext);
  const { element, findings, value, setValue } = props;
  const { format, style } = element;
  const multiline = style === "multiline" && (format === undefined || format === "pattern");
  // A datetime is shown as the wall time it is in the zone, and a wall time
  // typed whole is sent as the instant it is there; text that is not yet one
  // is shown and sent as typed.
  const datetime = format === "datetime";
  const drawn = datetime ? (wallFor(value, zone) ?? shown(value)) : shown(value);
  return question(
    element,
    findings,
    el(TextInput, {
      value: drawn,
      placeholder: present(element.placeholder),
      multiline: multiline ? true : undefined,
      ...keyboardOf(format),
      accessibilityLabel: controlName(element),
      accessibilityHint: present(element.accessible_description),
      onChangeText: (text: string) =>
        setValue(datetime && text !== "" ? instantFor(text, zone) : text),
    }),
  );
}

function DefaultChoiceQuestion(props: Props<"choice_question">): ReactNode {
  const { element, findings, value, setValue } = props;
  const many = element.select === "many";
  const options = Array.isArray(element.answer_options) ? element.answer_options : [];
  const chosen: readonly string[] = many
    ? Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : []
    : typeof value === "string"
      ? [value]
      : [];
  const pick = (optionValue: string) => {
    if (!many) {
      setValue(optionValue);
      return;
    }
    const on = !chosen.includes(optionValue);
    const rest = chosen.filter((v) => v !== optionValue);
    setValue(on ? [...rest, optionValue] : rest);
  };
  return question(
    element,
    findings,
    el(
      View,
      {
        accessibilityRole: many ? undefined : "radiogroup",
        accessibilityLabel: controlName(element),
        accessibilityHint: present(element.accessible_description),
      },
      ...options.map((option, index) => {
        const description = present(option.description);
        return el(
          Pressable,
          {
            key: `option-${index + 1}`,
            accessibilityRole: many ? "checkbox" : "radio",
            accessibilityLabel: option.label,
            accessibilityHint: description,
            accessibilityState: { checked: chosen.includes(option.value) },
            onPress: () => pick(option.value),
          },
          el(Text, {}, option.label),
          description === null ? null : el(Text, {}, description),
        );
      }),
    ),
  );
}

function DefaultBooleanQuestion(props: Props<"boolean_question">): ReactNode {
  const { element, findings, value, setValue } = props;
  return question(
    element,
    findings,
    el(Switch, {
      value: value === true,
      accessibilityLabel: controlName(element),
      accessibilityHint: present(element.accessible_description),
      onValueChange: (on: boolean) => setValue(on),
    }),
  );
}

function DefaultSecretQuestion(props: Props<"secret_question">): ReactNode {
  const { heldText } = useContext(DrawingContext);
  const { element, findings, value, setValue } = props;
  return question(
    element,
    findings,
    el(TextInput, {
      // What the visitor typed, held by this question's own hook; the
      // element the server presented is never read for it.
      value: typeof value === "string" ? value : "",
      secureTextEntry: true,
      autoCorrect: false,
      autoCapitalize: "none",
      autoComplete: "off",
      accessibilityLabel: controlName(element),
      accessibilityHint: present(element.accessible_description),
      onChangeText: (text: string) => setValue(text),
    }),
    element.held === true ? el(Text, {}, heldText) : null,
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
 * The components this binding draws riddler's twelve element types with.
 * Each is a function of its own element's `ElementProps`, so a host reads
 * one back out, `defaultComponents.text` say, and draws or wraps it with no
 * cast; `components` passed to `useJourney` or `Journey` are merged over
 * them, and any of them may be replaced.
 */
export const defaultComponents: {
  readonly [T in RiddlerElement["type"]]: (
    props: ElementProps<Extract<RiddlerElement, { type: T }>>,
  ) => ReactNode;
} = Object.freeze({
  heading: DefaultHeading,
  text: DefaultText,
  image: DefaultImage,
  divider: DefaultDivider,
  link: DefaultLink,
  text_question: DefaultTextQuestion,
  choice_question: DefaultChoiceQuestion,
  boolean_question: DefaultBooleanQuestion,
  secret_question: DefaultSecretQuestion,
  button: DefaultButton,
  group: DefaultGroup,
  row: DefaultRow,
});
