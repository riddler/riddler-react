// The four GraphQL documents the built-in transport sends to riddler_graphql:
// the `journey` read, with or without a draft, and the `startJourney`,
// `submitJourney` and `goBack` mutations.
//
// They are plain strings: nothing here parses them, and no GraphQL library
// ships. Each names its root field and no root type, because a host's roots
// carry the host's names. Each takes the optional `supports` variable, and
// each selects `__typename` and every field of the three answer types, the
// payload and the finding, so that what comes back fills the envelope in
// `envelope.ts` whole. A test parses every document and validates it against
// the vendored schema definition (`vendor/riddler_graphql/riddler_graphql.graphql`).
//
// They are internal to the core: the entry point does not export them.
//
// The read is one document for both of its forms: `$draft` is nullable, and
// riddler_graphql answers a read without a draft, or with a null one, as the
// plain read.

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
