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
