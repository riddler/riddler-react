// The public types both React bindings share (ADR-0001, "TypeScript
// signatures"): what a component in the registry is handed, the registry
// itself, the hook's options and what the hook answers. Each binding
// re-exports them; this folder is not an entry point of its own.

import type { ComponentType, ReactNode } from "react";
import type { HostElements, JourneyElement, RiddlerElement } from "../core/elements.generated.js";
import type { JourneyAnswer, JourneyFinding, JourneyScopeInput } from "../core/envelope.js";
import type { JourneyStatus, PollingOptions } from "../core/journey.js";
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
  /**
   * `setResponse` for this element's key; a no-op for an element that is not a
   * question. A secret question's is for one visit to its screen; see
   * `useQuestion`.
   */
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
 * An element type to the component that draws it (ADR-0001, Decision 8, and
 * its Note of 2026-12-11 on the DOM components). Each of riddler's types, and
 * each type a host adds to `HostElements` (Decision 9), takes a component -
 * a function, a `memo` or a class - written for that type's own element, and
 * refuses one written for another type's.
 */
export type ComponentMap = {
  [T in (RiddlerElement | HostElements[keyof HostElements])["type"]]?: ComponentType<
    ElementProps<Extract<RiddlerElement | HostElements[keyof HostElements], { type: T }>>
  >;
};

/**
 * The registry as the bindings read it: a type, any string, to the component
 * that draws it. Internal to the bindings; a host writes a `ComponentMap`.
 */
export type Registry = { readonly [type: string]: ComponentType<ElementProps<never>> };

/** riddler's element of the type `T`. */
export type RiddlerElementOf<T extends RiddlerElement["type"]> = Extract<
  RiddlerElement,
  { type: T }
>;

/**
 * riddler's twelve types, each to a component written for its own element:
 * the type of a binding's `defaultComponents`. A default read back out of it
 * is a function of its own element's props, so a host draws or wraps it with
 * no cast, and it is a `ComponentMap`.
 */
export type RiddlerComponents = {
  readonly [T in RiddlerElement["type"]]: (props: ElementProps<RiddlerElementOf<T>>) => ReactNode;
};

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
  /**
   * The numbers a waiting Journey is polled on, each optional (ADR-0001,
   * Decision 14, and its Note of 2026-12-31 on the polling option). They are
   * compared by value, so an object written inline on every render changes
   * nothing. Keep them fixed while a Journey is mounted: a number that
   * changes builds the Journey's state again, which asks the server for the
   * Journey again and drops what the visitor has typed and not sent.
   */
  polling?: PollingOptions;
  /**
   * A zone name, such as `"America/Denver"`, that a datetime question is
   * drawn and sent in, in place of the device's own zone; read only beside
   * `zoneOffset` (ADR-0001, Decision 15, and its Note of 2026-12-11). Read by
   * the default components the `Journey` component draws, not by the hook.
   */
  timeZone?: string;
  /**
   * The offset `timeZone` has at a wall time, in whole minutes east of UTC
   * (`-420` seven hours behind it). It is handed the wall time,
   * `YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:SS`, and the zone's name, and for
   * a wall time the zone skips or passes twice it answers the offset in force
   * before the change. Read only beside `timeZone`: where either is absent,
   * the device's own offset is read from `Date`. Read by the default
   * components the `Journey` component draws, not by the hook.
   */
  zoneOffset?: (wallTime: string, timeZone: string) => number;
  /**
   * The origin a host-relative `src` or `href`, one opening on a single `/`,
   * is resolved against, such as `"https://library.example"`. Where it is
   * absent, or is not an `https:` URL, such an image or link is not drawn.
   * Read by the default components the `Journey` component draws, not by the
   * hook.
   */
  baseUrl?: string;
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
