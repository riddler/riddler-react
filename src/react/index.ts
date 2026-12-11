// The React DOM binding: `@riddler/react`.
//
// This entry will hold the components that render elements in a browser. It is
// one of the two binding folders, so it may import `react` once that optional
// peer is in use; the headless core under `src/core` may not.
//
// Each binding re-exports the core's public names.

export * from "../core/index.js";
