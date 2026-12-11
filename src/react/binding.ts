// The React DOM binding's hook, built from the shared React folder
// (`src/hooks`) over this binding's default components, with polling paused
// while the page is hidden. The entry point and the `Journey` component both
// read it from here.

import { createUseJourney } from "../hooks/use-journey.js";
import { defaultComponents } from "./components.js";
import { watchVisibility } from "./visibility.js";

/**
 * Holds one Journey: starts or resumes it, draws its answer and answers the
 * moves a host makes. Polling pauses while the page is hidden.
 */
export const useJourney = createUseJourney(defaultComponents, watchVisibility);
