// The React Native binding: `@riddler/react/native`.
//
// It holds the hook and the registry, built from the shared React folder
// (`src/hooks`) with this binding's default components. It is one of the
// two binding folders, so it may import `react` and `react-native`; the
// headless core under `src/core` may not. Pausing polls while the app is in
// the background is not wired here yet: the shared hook takes a watch for
// it, and this binding passes none.
//
// Each binding re-exports the core's public names.

import type { ComponentMap } from "../hooks/types.js";
import { createUseJourney } from "../hooks/use-journey.js";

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

/** Holds one Journey: starts or resumes it, draws its answer and answers the moves a host makes. */
export const useJourney = createUseJourney(defaults);
