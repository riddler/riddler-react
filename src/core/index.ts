// The headless core: `@riddler/react/core`.
//
// This entry holds what the React DOM binding and the React Native binding
// share, written so that a host with no React at all can use it too. Nothing
// here imports Node, the DOM, React or React Native; the gate's neutrality
// stage refuses each of them.
//
// The element types are generated from riddler's presented-answer schema and
// committed (`elements.generated.ts`); they are types only and add nothing at
// run time.

export type { HostElements, JourneyElement, RiddlerElement } from "./elements.generated.js";
