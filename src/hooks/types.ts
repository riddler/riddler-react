// The public types both React bindings share (ADR-0001, "TypeScript
// signatures"): what a component in the registry is handed, the registry
// itself, the hook's options and what the hook answers. Each binding
// re-exports them; this folder is not an entry point of its own.

import type { ComponentType, ReactNode } from "react";
import type { JourneyElement } from "../core/elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyScopeInput } from "../core/envelope.js";
import type { JourneyStatus } from "../core/journey.js";
import type { JourneyTransport } from "../core/transport.js";

/** What a component in the registry is handed for one element (ADR-0001, Decision 8). */
export interface ElementProps<E extends JourneyElement = JourneyElement> {
  element: E;
  /** True on a blocked screen (ADR-0001, Decision 7). */
  blocked: boolean;
  /** The findings whose `elementKey` is this element's key. */
  findings: JourneyFinding[];
  /**
   * A question's value: the response held for its key, or, for a
   * `secret_question`, what the visitor has typed, held by that question's
   * hook alone (ADR-0001, Decision 11). Undefined for an element that is not a question.
   */
  value: unknown;
  /** `setResponse` for this element's key; a no-op for an element that is not a question. */
  setValue(value: unknown): void;
  /**
   * For a `button`, `submit` with its outcome, through the core, which
   * refuses a blocked screen before the transport; a no-op otherwise.
   */
  press(): void;
  /** For a `group` or a `row`, its elements drawn through the registry; null otherwise. */
  children: ReactNode;
}

/**
 * An element type to the component that draws it (ADR-0001, Decision 8). A
 * component written for any one element type's props is accepted: the
 * registry hands each component the props of the element it draws.
 */
export type ComponentMap = { [type: string]: ComponentType<ElementProps<never>> };

/** What `useJourney` is handed. */
export interface UseJourneyOptions {
  transport: JourneyTransport;
  /** The Journey to resume, or the Path and scope to start one under. */
  journey?: string;
  start?: { path: string; scope: JourneyScopeInput };
  /** Merged over the package's defaults; any default may be replaced. */
  components?: ComponentMap;
  /** The host's own set names, sent after `riddler.screens/2`. */
  sets?: readonly string[];
  /** Off unless true (ADR-0001, Decision 12). */
  drafts?: boolean;
  /** A zone name; the device's own zone where absent (ADR-0001, Decision 15). */
  timeZone?: string;
}

/** What `useJourney` answers: where the Journey is, and the moves a host makes. */
export interface JourneyHandle {
  status: JourneyStatus;
  answer: JourneyAnswer | null;
  findings: JourneyFinding[];
  /** True when the drawn screen holds an element the registry does not draw. */
  blocked: boolean;
  submit(outcome: string): void;
  back(): void;
  setResponse(key: string, value: unknown): void;
}
