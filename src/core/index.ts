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

// The envelope (`envelope.ts`) is the core's own, written by hand in GraphQL's
// spelling and checked against riddler_graphql's schema definition by a test;
// it is types only as well.

export type {
  JourneyAnswer,
  JourneyFinding,
  JourneyPayload,
  JourneyScopeInput,
} from "./envelope.js";

// The transport seam (`transport.ts`): the interface a server is reached
// through and the one error a transport rejects with.

export { JourneyError, type JourneyTransport, type Responses } from "./transport.js";

// The one transport the package ships (`graphql-transport.ts`): riddler_graphql
// over plain `fetch`, with no GraphQL client library.

export { graphqlTransport } from "./graphql-transport.js";

// The Journey's state machine (`journey.ts`): what a host with no React
// builds, drives and subscribes to, and what both bindings' `useJourney` is
// built on. The function and the types its signature names are exported, and
// nothing else of that module.

export {
  createJourneyMachine,
  type JourneyMachine,
  type JourneyMachineOptions,
  type JourneySnapshot,
  type JourneyStatus,
  type PollingOptions,
} from "./journey.js";
