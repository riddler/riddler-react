// The React Native binding's `Journey` component (ADR-0001, Decisions 5, 7
// and 8, and the Note of 2026-12-11 on the DOM components): one Journey,
// held by `useJourney`, with its screen laid out.
//
// A screen is a `View`: its title as a header `Text`, its progress as a
// progress bar holding the text `step / of`, the findings that name no
// element drawn on it as alert `Text`s, the notice of a blocked screen, the
// elements drawn through the registry in the answer's order, and the Back
// control where `moves.back` is true. On a blocked screen every button is
// drawn disabled and Back stays enabled; the core refuses a submit of it
// before the transport whatever a button does. A waiting answer the server
// gave because the client does not draw the screen's types is the notice
// alone. Every other state draws nothing; a host that shows one reads the
// status from `useJourney`.
//
// React Native has no class, and nothing this component draws itself is
// styled, so it takes no `className`: the DOM binding's is a class on its
// `section`.

import { createElement, Fragment, type ReactElement, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { DrawingContext } from "../hooks/drawing.js";
import { ElementList } from "../hooks/elements.js";
import {
  defaultBackLabel,
  defaultProgressLabel,
  defaultUnknownText,
  present,
  screenFindingsOf,
  useDrawing,
} from "../hooks/screen.js";
import type { UseJourneyOptions } from "../hooks/types.js";
import { internalsOf } from "../hooks/use-journey.js";
import { useJourney } from "./binding.js";
import { findingList } from "./components.js";

/**
 * Holds one Journey and draws its screen with the registry's components:
 * the package's defaults with the host's `components` merged over them.
 */
export function Journey(
  props: UseJourneyOptions & {
    /**
     * The notice on a screen holding an element the client does not draw;
     * "Part of this screen cannot be shown here, so it cannot be sent." where absent.
     */
    unknownText?: string;
    /** The Back control's text; "Back" where absent. */
    backLabel?: string;
    /** The accessible name of the progress bar; "Progress" where absent. */
    progressLabel?: string;
    /** What a secret question presented as held shows; "A value is held." where absent. */
    heldText?: string;
  },
): ReactElement {
  const { unknownText, backLabel, progressLabel } = props;
  const handle = useJourney(props);
  const inner = internalsOf(handle);
  const { answer, blocked } = handle;
  const drawing = useDrawing(props, answer, null);
  const notice = (): ReactNode =>
    createElement(Text, null, present(unknownText) ?? defaultUnknownText);

  if (answer === null || inner === undefined) return createElement(Fragment);
  if (answer.__typename === "JourneyWaiting") {
    if (!blocked) return createElement(Fragment);
    return createElement(View, null, notice());
  }
  if (answer.__typename !== "JourneyScreen") return createElement(Fragment);

  const title = present(answer.screen?.title);
  const { progress } = answer;

  return createElement(
    DrawingContext.Provider,
    { value: drawing },
    createElement(
      View,
      null,
      title === null ? null : createElement(Text, { accessibilityRole: "header" }, title),
      progress === null || progress === undefined
        ? null
        : createElement(
            View,
            {
              accessibilityRole: "progressbar",
              accessibilityLabel: present(progressLabel) ?? defaultProgressLabel,
              accessibilityValue: { min: 0, max: progress.of, now: progress.step },
            },
            createElement(Text, null, `${progress.step} / ${progress.of}`),
          ),
      ...findingList(screenFindingsOf(inner.snapshot), "alert"),
      blocked ? notice() : null,
      createElement(ElementList, { handle, elements: answer.elements }),
      answer.moves?.back === true
        ? createElement(
            Pressable,
            {
              accessibilityRole: "button",
              accessibilityState: { disabled: false },
              onPress: () => handle.back(),
            },
            createElement(Text, null, present(backLabel) ?? defaultBackLabel),
          )
        : null,
    ),
  );
}
