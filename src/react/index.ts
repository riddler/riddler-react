// The React DOM binding: `@riddler/react`.
//
// It holds the hook and the registry, built from the shared React folder
// (`src/hooks`) with this binding's default components, and pauses a
// waiting Journey's polls while the page is hidden. It is one of the two
// binding folders, so it may import `react` and read the document; the
// headless core under `src/core` may not.
//
// Each binding re-exports the core's public names.

import type { ComponentMap } from "../hooks/types.js";
import { createUseJourney } from "../hooks/use-journey.js";
import { watchVisibility } from "./visibility.js";

export * from "../core/index.js";
export type {
  ComponentMap,
  ElementProps,
  JourneyHandle,
  UseJourneyOptions,
} from "../hooks/types.js";

/**
 * The components this binding draws each element type with. The default
 * components land type by type; until one is here, an element of its type
 * is drawn only by a component the host registers, and is otherwise one the
 * client does not draw.
 */
const defaults: ComponentMap = Object.freeze({});

/**
 * Holds one Journey: starts or resumes it, draws its answer and answers the
 * moves a host makes. Polling pauses while the page is hidden.
 */
export const useJourney = createUseJourney(defaults, watchVisibility);
