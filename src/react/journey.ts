// The React DOM binding's `Journey` component (ADR-0001, Decisions 5, 7 and
// 8, and the Note of 2026-12-11 on the DOM components): one Journey, held by
// `useJourney`, with its screen laid out.
//
// A screen is a `<section>`: its title as the `<h1>` that labels it, its
// progress as a `<progress>`, the findings that name no element drawn on it
// above the elements with `role="alert"`, the notice of a blocked screen, the
// elements drawn through the registry in the answer's order, and the Back
// control where `moves.back` is true. On a blocked screen every button is
// drawn disabled and Back stays enabled; the core refuses a submit of it
// before the transport whatever a button does. A waiting answer the server
// gave because the client does not draw the screen's types is the notice
// alone. Every other state draws nothing; a host that shows one reads the
// status from `useJourney`.

import { createElement, Fragment, type ReactElement, type ReactNode, useId, useMemo } from "react";
import type { JourneyElement } from "../core/elements.generated.js";
import type { JourneyFinding } from "../core/envelope.js";
import { hostZone } from "../hooks/datetime.js";
import { type Drawing, DrawingContext, defaultHeldText } from "../hooks/drawing.js";
import { ElementList } from "../hooks/elements.js";
import type { UseJourneyOptions } from "../hooks/types.js";
import { internalsOf } from "../hooks/use-journey.js";
import { useJourney } from "./binding.js";
import { findingList } from "./components.js";

/** riddler_live_view's sentence for a screen holding an element nothing draws. */
const defaultUnknownText = "Part of this screen cannot be shown here, so it cannot be sent.";
const defaultBackLabel = "Back";
const defaultProgressLabel = "Progress";

function present(text: unknown): string | null {
  return typeof text === "string" && text.trim() !== "" ? text : null;
}

/** Every key on `elements` and inside them, at any depth. */
function keysWithin(elements: Iterable<JourneyElement>, into: Set<string>): Set<string> {
  for (const element of elements) {
    const { key, elements: inner } = element as { key?: unknown; elements?: unknown };
    if (typeof key === "string") into.add(key);
    if (Array.isArray(inner)) keysWithin(inner as JourneyElement[], into);
  }
  return into;
}

/** The types of the undrawn elements, each once, in the order first met. */
function undrawnTypes(undrawn: ReadonlySet<JourneyElement>): string {
  const types: string[] = [];
  for (const element of undrawn) {
    const { type } = element as { type?: unknown };
    if (typeof type === "string" && !types.includes(type)) types.push(type);
  }
  return types.join(" ");
}

/**
 * Holds one Journey and draws its screen with the registry's components:
 * the package's defaults with the host's `components` merged over them.
 */
export function Journey(
  props: UseJourneyOptions & {
    /** Classes added to the screen's own `riddler-screen`. */
    className?: string;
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
  const {
    className,
    unknownText,
    backLabel,
    progressLabel,
    heldText,
    baseUrl,
    timeZone,
    zoneOffset,
  } = props;
  const handle = useJourney(props);
  const base = useId();
  const inner = internalsOf(handle);
  const { answer, blocked } = handle;
  const zone = useMemo(() => hostZone(timeZone, zoneOffset), [timeZone, zoneOffset]);
  const noticeId = blocked ? `${base}-notice` : null;
  const outcomes =
    answer !== null &&
    answer.__typename === "JourneyScreen" &&
    Array.isArray(answer.moves?.outcomes)
      ? answer.moves.outcomes
      : null;
  const drawing = useMemo<Drawing>(
    () => ({
      baseUrl,
      zone,
      heldText: present(heldText) ?? defaultHeldText,
      outcomes,
      noticeId,
    }),
    [baseUrl, zone, heldText, outcomes, noticeId],
  );

  const sectionClass = className ? `riddler-screen ${className}` : "riddler-screen";
  const notice = (undrawn: string): ReactNode =>
    createElement(
      "p",
      {
        id: noticeId ?? undefined,
        role: "status",
        className: "riddler-unknown",
        "data-riddler-unknown": undrawn,
      },
      present(unknownText) ?? defaultUnknownText,
    );

  if (answer === null || inner === undefined) return createElement(Fragment);
  if (answer.__typename === "JourneyWaiting") {
    if (!blocked) return createElement(Fragment);
    return createElement("section", { className: sectionClass }, notice(""));
  }
  if (answer.__typename !== "JourneyScreen") return createElement(Fragment);

  const { snapshot } = inner;
  // A finding that names an element nothing draws has nowhere beside it to
  // go, so it is drawn with the screen's own.
  const hidden = keysWithin(snapshot.undrawn, new Set());
  const screenFindings: JourneyFinding[] = [...snapshot.screenFindings];
  for (const [key, findings] of snapshot.elementFindings) {
    if (hidden.has(key)) screenFindings.push(...findings);
  }
  const findingBase = `${base}-screen`;
  const findingIds = screenFindings.map((_finding, index) => `${findingBase}-finding-${index + 1}`);
  const title = present(answer.screen?.title);
  const titleId = `${base}-title`;
  const { progress } = answer;

  return createElement(
    DrawingContext.Provider,
    { value: drawing },
    createElement(
      "section",
      {
        className: sectionClass,
        "data-riddler-screen": answer.screen?.key,
        "aria-labelledby": title === null ? undefined : titleId,
        "aria-describedby": findingIds.length === 0 ? undefined : findingIds.join(" "),
      },
      title === null
        ? null
        : createElement(
            "h1",
            { id: titleId, className: "riddler-screen-title", "data-riddler-title": "" },
            title,
          ),
      progress === null || progress === undefined
        ? null
        : createElement(
            "progress",
            {
              className: "riddler-progress",
              "data-riddler-progress": "",
              value: progress.step,
              max: progress.of,
              "aria-label": present(progressLabel) ?? defaultProgressLabel,
            },
            `${progress.step} / ${progress.of}`,
          ),
      ...findingList(screenFindings, findingBase, "alert"),
      blocked ? notice(undrawnTypes(snapshot.undrawn)) : null,
      createElement(
        "div",
        { className: "riddler-elements", "data-riddler-elements": "" },
        createElement(ElementList, { handle, elements: answer.elements }),
      ),
      answer.moves?.back === true
        ? createElement(
            "button",
            {
              type: "button",
              className: "riddler-back",
              "data-riddler-back": "",
              onClick: () => handle.back(),
            },
            present(backLabel) ?? defaultBackLabel,
          )
        : null,
    ),
  );
}
