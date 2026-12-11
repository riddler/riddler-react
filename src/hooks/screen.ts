// What both bindings' `Journey` components read from a Journey before they
// lay a screen out (ADR-0001, Decisions 5, 7 and 8, and the Note of
// 2026-12-11 on the DOM components): the texts a host may replace and their
// defaults, which findings are drawn with the screen rather than beside an
// element, what a finding shows, and what the default components read beside
// their props.
//
// Each binding draws these with its own primitives; the rules are here once.
// It is internal to the bindings: no entry point exports it.

import { useMemo } from "react";
import type { JourneyElement } from "../core/elements.generated.js";
import type { JourneyAnswer, JourneyFinding } from "../core/envelope.js";
import type { JourneySnapshot } from "../core/journey.js";
import { hostZone } from "./datetime.js";
import { type Drawing, defaultHeldText } from "./drawing.js";
import type { UseJourneyOptions } from "./types.js";

/** riddler_live_view's sentence for a screen holding an element nothing draws. */
export const defaultUnknownText = "Part of this screen cannot be shown here, so it cannot be sent.";
export const defaultBackLabel = "Back";
export const defaultProgressLabel = "Progress";

/** The texts a `Journey` component draws that a host may replace. */
export interface ScreenTexts {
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
}

/** `text` where it is a string with something other than spaces in it; null otherwise. */
export function present(text: unknown): string | null {
  return typeof text === "string" && text.trim() !== "" ? text : null;
}

/** What a finding shows: its `authorMessage` where it has one, else its `message`. */
export function findingText(finding: JourneyFinding): string {
  return present(finding.authorMessage) ?? finding.message;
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

/**
 * The findings drawn with the screen rather than beside an element: those
 * that name no element, and those that name an element nothing draws, which
 * has nowhere beside it to put them.
 */
export function screenFindingsOf(snapshot: JourneySnapshot): JourneyFinding[] {
  const hidden = keysWithin(snapshot.undrawn, new Set());
  const findings: JourneyFinding[] = [...snapshot.screenFindings];
  for (const [key, held] of snapshot.elementFindings) {
    if (hidden.has(key)) findings.push(...held);
  }
  return findings;
}

/** The types of the undrawn elements, each once, in the order first met, joined by spaces. */
export function undrawnTypes(undrawn: ReadonlySet<JourneyElement>): string {
  const types: string[] = [];
  for (const element of undrawn) {
    const { type } = element as { type?: unknown };
    if (typeof type === "string" && !types.includes(type)) types.push(type);
  }
  return types.join(" ");
}

/** The outcomes the drawn screen's moves list; null where no screen with a list is drawn. */
function outcomesOf(answer: JourneyAnswer | null): readonly string[] | null {
  return answer !== null &&
    answer.__typename === "JourneyScreen" &&
    Array.isArray(answer.moves?.outcomes)
    ? answer.moves.outcomes
    : null;
}

/** What a `Journey` component hands its default components, for `answer` and the host's options. */
export function useDrawing(
  options: Pick<UseJourneyOptions, "baseUrl" | "timeZone" | "zoneOffset"> & ScreenTexts,
  answer: JourneyAnswer | null,
  noticeId: string | null,
): Drawing {
  const { baseUrl, timeZone, zoneOffset, heldText } = options;
  const zone = useMemo(() => hostZone(timeZone, zoneOffset), [timeZone, zoneOffset]);
  const outcomes = outcomesOf(answer);
  return useMemo<Drawing>(
    () => ({
      baseUrl,
      zone,
      heldText: present(heldText) ?? defaultHeldText,
      outcomes,
      noticeId,
    }),
    [baseUrl, zone, heldText, outcomes, noticeId],
  );
}
