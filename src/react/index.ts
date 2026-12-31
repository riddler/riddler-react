// The React DOM binding: `@riddler/react`.
//
// It holds the hooks, the registry, one unstyled default component per
// element type and the `Journey` component that lays a screen out with them,
// built from the shared React folder (`src/hooks`), and pauses a waiting
// Journey's polls while the page is hidden. It is one of the two binding
// folders, so it may import `react` and read the document; the headless core
// under `src/core` may not. No stylesheet ships: the components draw plain
// HTML with `riddler-*` classes and `data-riddler-*` attributes for a host's
// own stylesheet.
//
// Each binding re-exports the core's public names.

export * from "../core/index.js";
export { useQuestion } from "../hooks/question.js";
export type {
  ComponentMap,
  ElementProps,
  JourneyHandle,
  UseJourneyOptions,
} from "../hooks/types.js";
export { useJourney } from "./binding.js";
export { defaultComponents } from "./components.js";
export { Journey } from "./journey.js";
