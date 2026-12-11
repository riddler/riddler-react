// The core's envelope: what riddler_graphql answers for a Journey, written by
// hand in GraphQL's spelling (`retryAfterMs`, `elementKey`, `authorMessage`).
//
// Each type below names the type of the vendored schema definition it mirrors
// (`vendor/riddler_graphql/riddler_graphql.graphql`), and a test checks it
// against that file field by field and null by null: a field the file
// declares nullable is `| null` here, and a field it declares non-null is not.
// Elements stay in riddler's spelling (`JourneyElement`), because they cross
// unchanged inside the file's `RiddlerJSON` scalar.
//
// These are types only and add nothing at run time.

import type { JourneyElement } from "./elements.generated.js";

/** The scope a Journey is started under: `JourneyScopeInput`. */
export interface JourneyScopeInput {
  kind: string;
  id: string;
}

/** Why a mutation was refused: `JourneyFinding`, its position `JourneyPosition`. */
export interface JourneyFinding {
  code: string;
  message: string;
  field: string | null;
  elementKey: string | null;
  position: { line: number; column: number } | null;
  authorMessage: string | null;
}

/**
 * Where a Journey is for the visitor: the union `JourneyAnswer`, one member
 * per `__typename`.
 */
export type JourneyAnswer =
  | {
      __typename: "JourneyScreen";
      screen: { key: string; title: string | null };
      elements: JourneyElement[];
      moves: { outcomes: string[]; back: boolean };
      progress: { step: number; of: number } | null;
      hash: string | null;
    }
  | { __typename: "JourneyWaiting"; reason: string | null; retryAfterMs: number | null }
  | { __typename: "JourneyDone"; result: unknown };

/** What a Journey mutation answers: `JourneyPayload`. */
export interface JourneyPayload {
  journey: string;
  answer: JourneyAnswer | null;
  findings: JourneyFinding[];
}
