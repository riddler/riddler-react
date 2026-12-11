// What a binding's `Journey` component hands the default components beside
// each element's own props (ADR-0001, the Note of 2026-12-11 on the DOM
// components): the host's options a default reads, and what the screen
// drawn says of its buttons.
//
// A host's own component is handed `ElementProps` and nothing from here; a
// default drawn outside a `Journey` reads the values below.
//
// It is internal to the bindings: no entry point exports it.

import { createContext } from "react";
import type { HostZone } from "./datetime.js";

/** riddler_live_view's sentence for a secret question presented as held. */
export const defaultHeldText = "A value is held.";

export interface Drawing {
  /** What a host-relative `src` or `href` is resolved against. */
  readonly baseUrl: string | undefined;
  /** The host's zone, or null for the device's own. */
  readonly zone: HostZone | null;
  /** What a secret question presented as held shows. */
  readonly heldText: string;
  /** The outcomes the drawn screen's moves list; null where no screen is known. */
  readonly outcomes: readonly string[] | null;
  /** The `id` of the notice a blocked screen draws, which its buttons name; null otherwise. */
  readonly noticeId: string | null;
}

export const DrawingContext = createContext<Drawing>({
  baseUrl: undefined,
  zone: null,
  heldText: defaultHeldText,
  outcomes: null,
  noticeId: null,
});
