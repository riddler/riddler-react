// The React Native binding: `@riddler/react/native`.
//
// It holds the hooks, the registry, the default components React Native draws
// the element types with and the `Journey` component that lays a screen out
// with them, built from the shared React folder (`src/hooks`), and pauses a
// waiting Journey's polls while the app is in the background. It is one of
// the two binding folders, so it may import `react` and `react-native`; the
// headless core under `src/core` may not. Nothing is styled but a `row`'s
// layout, a row's element's weight, an `image`'s size and a `divider`'s line.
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
