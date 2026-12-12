// A host reads a React Native default component back out and wraps it with
// no cast (ADR-0001, the Note of 2026-12-11 on the React Native components;
// the name `defaultComponents` from `@riddler/react/native` was ruled by the
// operator, 2026-12-11), proven at the type level through that entry point.
// Compiled by the typecheck script beside `wrap-default.ts`.

import {
  type ComponentMap,
  defaultComponents,
  type ElementProps,
  Journey,
  type RiddlerElement,
} from "@riddler/react/native";
import { createElement, memo, type ReactNode } from "react";
import { View } from "react-native";

type TextElement = Extract<RiddlerElement, { type: "text" }>;
type ImageElement = Extract<RiddlerElement, { type: "image" }>;

// The default is a function of the text element's own props, so it is drawn
// with them as they are, and its element's fields are typed.
const Framed = (props: ElementProps<TextElement>): ReactNode =>
  createElement(
    View,
    { accessibilityLabel: props.element.text },
    createElement(defaultComponents.text, props),
  );

// The wrapper goes back into a registry the hook and the component take.
export const components: ComponentMap = { text: Framed, button: defaultComponents.button };
export const drawn = createElement(Journey, {
  transport: {} as Parameters<typeof Journey>[0]["transport"],
  journey: "journey-1",
  components,
  baseUrl: "https://library.example",
  unknownText: "This screen needs the staff app.",
  backLabel: "Previous",
  progressLabel: "Step",
  heldText: "Your PIN is set.",
});

// The React Native `Journey` takes no class.
export const classed = createElement(Journey, {
  transport: {} as Parameters<typeof Journey>[0]["transport"],
  journey: "journey-1",
  // @ts-expect-error: React Native has no class, and the native Journey takes no className
  className: "patron-form",
});

const imageProps = {} as ElementProps<ImageElement>;
// @ts-expect-error: a default is drawn with its own element's props, not another type's
export const refused = createElement(defaultComponents.text, imageProps);

const MemoImage = memo((props: ElementProps<ImageElement>) =>
  createElement(View, { accessibilityLabel: props.element.alt }),
);
// @ts-expect-error: a memo written for an image is not a text's component
export const memoRefused: ComponentMap = { text: MemoImage };

// The question types are among the React Native defaults, each a function of
// its own element's props.
type SecretElement = Extract<RiddlerElement, { type: "secret_question" }>;
const Secret = (props: ElementProps<SecretElement>): ReactNode =>
  createElement(View, null, createElement(defaultComponents.secret_question, props));
export const questions: ComponentMap = {
  text_question: defaultComponents.text_question,
  choice_question: defaultComponents.choice_question,
  boolean_question: defaultComponents.boolean_question,
  secret_question: Secret,
};
const textProps = {} as ElementProps<TextElement>;
// @ts-expect-error: a secret question's default is not drawn with a text's props
export const secretRefused = createElement(defaultComponents.secret_question, textProps);
