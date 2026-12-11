// The React Native binding's hook, built from the shared React folder
// (`src/hooks`) over this binding's default components, with polling paused
// while the app is in the background. The entry point and the `Journey`
// component both read it from here.

import { createUseJourney } from "../hooks/use-journey.js";
import { watchAppState } from "./app-state.js";
import { defaultComponents } from "./components.js";

/**
 * Holds one Journey: starts or resumes it, draws its answer and answers the
 * moves a host makes. Polling pauses while the app is in the background.
 */
export const useJourney = createUseJourney(defaultComponents, watchAppState);
