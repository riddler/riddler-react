// The transport seam: how the core reaches a server.
//
// `JourneyTransport` is the interface of ADR-0001's Decision 3, five
// operations each handed the sets of element types the client names and each
// settling with the core's envelope or rejecting with one `JourneyError`.
// Nothing here knows GraphQL; the built-in transport and a host's adapter
// implement the interface.
//
// The schema definition declares the `journey` read and the three mutations
// nullable, and the record declares these operations non-null: a transport
// turns a null root answer into a rejection, so the core is handed an
// envelope or a `JourneyError` and nothing else.

import type { JourneyAnswer, JourneyPayload, JourneyScopeInput } from "./envelope.js";

/** Responses keyed by element key; always an object, `{}` when empty. */
export type Responses = Record<string, unknown>;

/** The seam between the core and a server (ADR-0001, Decision 3). */
export interface JourneyTransport {
  start(request: {
    path: string;
    scope: JourneyScopeInput;
    supports: readonly string[];
  }): Promise<JourneyPayload>;
  read(request: { journey: string; supports: readonly string[] }): Promise<JourneyAnswer>;
  submit(request: {
    journey: string;
    screen: string;
    outcome: string;
    responses: Responses;
    supports: readonly string[];
  }): Promise<JourneyPayload>;
  back(request: {
    journey: string;
    screen: string;
    supports: readonly string[];
  }): Promise<JourneyPayload>;
  draft?(request: {
    journey: string;
    draft: Responses;
    supports: readonly string[];
  }): Promise<JourneyAnswer>;
}

/**
 * What a transport rejects with. `"refused"` is the one refusal: a Journey
 * that does not exist and one the asker may not see are the same error.
 * `"invalid_scope"` is a start under a scope the server refuses,
 * `"draft_not_supported"` a Journey that takes no draft, and `"transport"`
 * anything else, a network failure included.
 *
 * Its message is engineering text, never shown to a visitor, and it never
 * carries a request's responses.
 */
export class JourneyError extends Error {
  readonly kind: "refused" | "invalid_scope" | "draft_not_supported" | "transport" | (string & {});

  constructor(kind: JourneyError["kind"], message: string) {
    super(message);
    this.name = "JourneyError";
    this.kind = kind;
  }
}
