# Supply your own transport

The package reaches the server through a `JourneyTransport`, an object with
`start`, `read`, `submit`, `back` and an optional `draft`. Its built-in
transport, `graphqlTransport`, posts with plain `fetch`. If your app already
sends its GraphQL through a client such as urql or Apollo, write a small
adapter over that client instead, so the Journey's requests use your
client's links, its authentication and its network stack.

This guide writes one for urql. The sample types the urql client by the two
members the adapter calls, so it compiles without urql installed.

## 1. Take the four documents

The adapter sends the same documents the built-in transport sends: the
`journey` read and the `startJourney`, `submitJourney` and `goBack`
mutations. Each takes `supports` and selects `__typename` and every field
of the core's envelope; the core's guards fail the Journey on an answer
that lacks a field the envelope requires.

<!-- sample: journey-documents.ts -->

```ts
// The four documents an adapter sends: riddler_graphql's `journey` read and its
// `startJourney`, `submitJourney` and `goBack` mutations, each taking
// `supports` and selecting every field the core reads.

const finding = `fragment JourneyFindingFields on JourneyFinding {
  code
  message
  field
  elementKey
  position {
    line
    column
  }
  authorMessage
}`;

const answer = `fragment JourneyAnswerFields on JourneyAnswer {
  __typename
  ... on JourneyScreen {
    screen {
      key
      title
    }
    elements
    moves {
      outcomes
      back
    }
    progress {
      step
      of
    }
    hash
  }
  ... on JourneyWaiting {
    reason
    retryAfterMs
  }
  ... on JourneyDone {
    result
  }
}`;

const payload = `fragment JourneyPayloadFields on JourneyPayload {
  journey
  answer {
    ...JourneyAnswerFields
  }
  findings {
    ...JourneyFindingFields
  }
}`;

/** The `journey` read; `$draft` left out or null reads the Journey as it is. */
export const journeyDocument = `query Journey($id: ID!, $draft: RiddlerJSON, $supports: [String!]) {
  journey(id: $id, draft: $draft, supports: $supports) {
    ...JourneyAnswerFields
  }
}

${answer}
`;

/** The `startJourney` mutation. */
export const startJourneyDocument = `mutation StartJourney($path: ID!, $scope: JourneyScopeInput!, $supports: [String!]) {
  startJourney(path: $path, scope: $scope, supports: $supports) {
    ...JourneyPayloadFields
  }
}

${payload}

${answer}

${finding}
`;

/** The `submitJourney` mutation. */
export const submitJourneyDocument = `mutation SubmitJourney(
  $journey: ID!
  $screen: String!
  $outcome: String!
  $responses: RiddlerJSON!
  $supports: [String!]
) {
  submitJourney(
    journey: $journey
    screen: $screen
    outcome: $outcome
    responses: $responses
    supports: $supports
  ) {
    ...JourneyPayloadFields
  }
}

${payload}

${answer}

${finding}
`;

/** The `goBack` mutation. */
export const goBackDocument = `mutation GoBack($journey: ID!, $screen: String!, $supports: [String!]) {
  goBack(journey: $journey, screen: $screen, supports: $supports) {
    ...JourneyPayloadFields
  }
}

${payload}

${answer}

${finding}
`;
```

## 2. Write the adapter

<!-- sample: urql-transport.ts -->

```ts
import {
  type JourneyAnswer,
  JourneyError,
  type JourneyPayload,
  type JourneyTransport,
} from "@riddler/react/core";
import {
  goBackDocument,
  journeyDocument,
  startJourneyDocument,
  submitJourneyDocument,
} from "./journey-documents";

/** The part of an urql `Client` this adapter calls. */
interface Client {
  query(
    document: string,
    variables: object,
    context: { requestPolicy: "network-only" },
  ): { toPromise(): Promise<Result> };
  mutation(document: string, variables: object): { toPromise(): Promise<Result> };
}

interface Result {
  data?: Record<string, unknown> | null;
  error?: { graphQLErrors: readonly { extensions?: { code?: unknown } }[] };
}

/** riddler_graphql's error codes, to the kind the core reads. */
const kinds: Record<string, string> = {
  NO_SUCH_JOURNEY: "refused",
  INVALID_JOURNEY_SCOPE: "invalid_scope",
  DRAFT_NOT_SUPPORTED: "draft_not_supported",
};

export function urqlTransport(client: Client): JourneyTransport {
  async function send(
    kind: "query" | "mutation",
    field: string,
    document: string,
    variables: object,
  ): Promise<unknown> {
    // A read asks the server every time, so a poll is never answered from the cache.
    const { data, error } = await (kind === "query"
      ? client.query(document, variables, { requestPolicy: "network-only" })
      : client.mutation(document, variables)
    ).toPromise();
    if (error !== undefined) {
      const known = error.graphQLErrors
        .map((e) => kinds[String(e.extensions?.code)])
        .find((found) => found !== undefined);
      throw new JourneyError(known ?? "transport", "the Journey request failed");
    }
    const value = data?.[field];
    if (value === null || value === undefined) {
      throw new JourneyError("transport", `no ${field} in the answer`);
    }
    return value;
  }

  return {
    start: async ({ path, scope, supports }) =>
      (await send("mutation", "startJourney", startJourneyDocument, {
        path,
        scope,
        supports,
      })) as JourneyPayload,
    read: async ({ journey, supports }) =>
      (await send("query", "journey", journeyDocument, { id: journey, supports })) as JourneyAnswer,
    submit: async ({ journey, screen, outcome, responses, supports }) =>
      (await send("mutation", "submitJourney", submitJourneyDocument, {
        journey,
        screen,
        outcome,
        responses,
        supports,
      })) as JourneyPayload,
    back: async ({ journey, screen, supports }) =>
      (await send("mutation", "goBack", goBackDocument, {
        journey,
        screen,
        supports,
      })) as JourneyPayload,
    draft: async ({ journey, draft, supports }) =>
      (await send("query", "journey", journeyDocument, {
        id: journey,
        draft,
        supports,
      })) as JourneyAnswer,
  };
}
```

What the adapter must keep:

- **Pass `supports` on as it is handed.** The core has already put
  `riddler.screens/2` first and your own sets after it.
- **Pass `responses` and `draft` on as they are handed.** Each is always an
  object keyed by element key, `{}` when empty.
- **Read without the cache.** A waiting Journey is polled by calling `read`
  again; an answer from the cache would never change.
- **Reject with a `JourneyError`, never with your client's error.** The
  core reads the error's `kind`: `refused` for riddler_graphql's
  `NO_SUCH_JOURNEY` (a Journey that does not exist and one the visitor may
  not see are the same refusal), `invalid_scope` for
  `INVALID_JOURNEY_SCOPE`, `draft_not_supported` for `DRAFT_NOT_SUPPORTED`,
  and `transport` for anything else. A null root answer is a rejection too.
- **Keep the request out of the error.** A `JourneyError`'s message never
  carries a request's responses. The core rebuilds every error it keeps from
  the kind and the message alone, so a `cause` you attach is dropped, but
  your own code may still hold it before then.

`draft` is optional. Leave it out and no draft is ever sent, whether or not
the app passes `drafts: true`.

## 3. Use it

<!-- sample: urql-journey.tsx -->

```tsx
import { Journey } from "@riddler/react";
import { client } from "./support-urql-client";
import { urqlTransport } from "./urql-transport";

const transport = urqlTransport(client);

export function PatronRegistration() {
  return (
    <Journey
      transport={transport}
      start={{ path: "patron_registration", scope: { kind: "branch", id: "central" } }}
    />
  );
}
```

## Apollo

An Apollo adapter is the same object over Apollo's own query and mutation
calls, keeping the same rules; this guide compiles only the urql one.
