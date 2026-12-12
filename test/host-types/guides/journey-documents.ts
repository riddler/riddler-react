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
