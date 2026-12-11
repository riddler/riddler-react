// A host reads a default component back out and wraps it with no cast
// (ADR-0001, the Note of 2026-12-11 on the DOM components), proven at the
// type level through the package's own entry point. Compiled by the
// typecheck script beside `branch-picker.ts`.

import {
  type ComponentMap,
  defaultComponents,
  type ElementProps,
  Journey,
  type RiddlerElement,
} from "@riddler/react";
import { createElement, type ReactNode } from "react";

type TextElement = Extract<RiddlerElement, { type: "text" }>;

// The default is a function of the text element's own props, so it is drawn
// with them as they are, and its element's fields are typed.
const Shaded = (props: ElementProps<TextElement>): ReactNode =>
  createElement(
    "div",
    { className: "shaded", title: props.element.text },
    createElement(defaultComponents.text, props),
  );

// The wrapper goes back into a registry the hook and the component take.
export const components: ComponentMap = { text: Shaded, button: defaultComponents.button };
export const drawn = createElement(Journey, {
  transport: {} as Parameters<typeof Journey>[0]["transport"],
  journey: "journey-1",
  components,
  baseUrl: "https://library.example",
  timeZone: "America/Denver",
  zoneOffset: (_wallTime: string, _timeZone: string) => -420,
  className: "patron-form",
  unknownText: "This screen needs the staff app.",
  backLabel: "Previous",
  progressLabel: "Step",
  heldText: "Your PIN is set.",
});

const imageProps = {} as ElementProps<Extract<RiddlerElement, { type: "image" }>>;
// @ts-expect-error: a default is drawn with its own element's props, not another type's
export const refused = createElement(defaultComponents.text, imageProps);
