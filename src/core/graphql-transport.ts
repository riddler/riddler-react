// The one transport the package ships: riddler_graphql's four root fields
// over plain `fetch`, with no GraphQL client library (ADR-0001, Decision 3).
//
// Each operation POSTs one of the documents in `graphql-documents.ts` as a
// JSON GraphQL request, `{ query, variables }`, to the host's URL, with the
// `fetch` the host passes or the global one, read when the request is made and
// never captured when this module loads. The host's headers are a value or a
// function, and a function is called once for each request, so a token it
// reads is the one in force when the request leaves.
//
// Every request names the sets of element types the client draws in
// `supports`: `riddler.screens/2` first, then the host's, never omitted. A
// submit's `responses` and a draft are always sent as a JSON object keyed by
// element key, `{}` when empty: the schema definition declares `responses`
// non-null, and the scalar refuses a list at the top of an argument.
//
// What comes back is settled or rejected, never thrown into the core:
//
//   - the root field's value, when the response carries no errors and the
//     value is not null;
//   - `JourneyError("refused")` for `NO_SUCH_JOURNEY`, the one refusal: a
//     Journey that does not exist and one the asker may not see are the same
//     code on the wire, and nothing here tells them apart;
//   - `JourneyError("invalid_scope")` for `INVALID_JOURNEY_SCOPE`;
//   - `JourneyError("draft_not_supported")` for `DRAFT_NOT_SUPPORTED`;
//   - `JourneyError("transport")` for anything else: another code, an error
//     with no code, a null root answer, a status outside 2xx, a body that is
//     not a JSON response and a request that never reached an answer.
//
// An error's message is engineering text written here. It carries the HTTP
// status and, for an unknown code, the code, and never a request's variables,
// its responses, its draft, its headers, a thrown value's message or the
// response body.

import type { JourneyAnswer, JourneyPayload } from "./envelope.js";
import {
  goBackDocument,
  journeyDocument,
  startJourneyDocument,
  submitJourneyDocument,
} from "./graphql-documents.js";
import { supportsFor } from "./journey.js";
import { JourneyError, type JourneyTransport, type Responses } from "./transport.js";

type Options = Parameters<typeof graphqlTransport>[0];
type Fetch = NonNullable<Options["fetch"]>;
type HeadersOption = Options["headers"];

/** The error codes riddler_graphql answers, to the kind each is rejected with. */
const kinds: Readonly<Record<string, JourneyError["kind"]>> = Object.freeze({
  NO_SUCH_JOURNEY: "refused",
  INVALID_JOURNEY_SCOPE: "invalid_scope",
  DRAFT_NOT_SUPPORTED: "draft_not_supported",
});

/** The messages of the three known kinds: fixed, so no answer's text reaches them. */
const messages: Readonly<Record<string, string>> = Object.freeze({
  refused: "the Journey is refused",
  invalid_scope: "the server refused the Journey's scope",
  draft_not_supported: "the Journey takes no draft",
});

/**
 * The one transport the package ships (ADR-0001, Decision 3).
 *
 * `fetch` is the part of `fetch` the transport uses, written out because the
 * core is typechecked with no DOM library; the `fetch` the DOM library and
 * Node declare each fits it, and the global one is used where none is
 * passed. `headers` is a value, or a function read for
 * each request.
 */
export function graphqlTransport(options: {
  url: string;
  fetch?: (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  headers?: Record<string, string> | (() => Record<string, string>);
}): JourneyTransport {
  const { url } = options;

  async function post(field: string, query: string, variables: object): Promise<unknown> {
    const fetch = options.fetch ?? (globalThis as { fetch?: Fetch }).fetch;
    if (typeof fetch !== "function") {
      throw new JourneyError("transport", "no fetch is available to send the request");
    }

    let init: Parameters<Fetch>[1];
    try {
      init = {
        method: "POST",
        headers: headersFor(options.headers),
        body: JSON.stringify({ query, variables }),
      };
    } catch {
      // The host's headers function threw, or a response could not be
      // written as JSON; neither thrown value is copied.
      throw new JourneyError("transport", "the request could not be built");
    }

    let response: Awaited<ReturnType<Fetch>>;
    try {
      response = await fetch(url, init);
    } catch {
      throw new JourneyError("transport", "the request failed before an answer arrived");
    }

    const status = statusOf(response);
    if (!response.ok) {
      throw new JourneyError("transport", `the server answered HTTP status ${status}`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new JourneyError(
        "transport",
        `the server answered HTTP status ${status} with a body that is not JSON`,
      );
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new JourneyError(
        "transport",
        `the server answered HTTP status ${status} with a body that is not a GraphQL response`,
      );
    }

    const { data, errors } = body as { data?: unknown; errors?: unknown };
    if (Array.isArray(errors) && errors.length > 0) throw errorFor(errors, status);

    const value =
      typeof data === "object" && data !== null ? (data as Record<string, unknown>)[field] : null;
    if (value === null || value === undefined) {
      throw new JourneyError(
        "transport",
        `the server answered HTTP status ${status} with no ${field}`,
      );
    }
    return value;
  }

  return {
    async start({ path, scope, supports }) {
      return (await post("startJourney", startJourneyDocument, {
        path,
        scope,
        supports: supportsFor(supports),
      })) as JourneyPayload;
    },

    async read({ journey, supports }) {
      return (await post("journey", journeyDocument, {
        id: journey,
        supports: supportsFor(supports),
      })) as JourneyAnswer;
    },

    async submit({ journey, screen, outcome, responses, supports }) {
      return (await post("submitJourney", submitJourneyDocument, {
        journey,
        screen,
        outcome,
        responses: objectOf(responses),
        supports: supportsFor(supports),
      })) as JourneyPayload;
    },

    async back({ journey, screen, supports }) {
      return (await post("goBack", goBackDocument, {
        journey,
        screen,
        supports: supportsFor(supports),
      })) as JourneyPayload;
    },

    async draft({ journey, draft, supports }) {
      return (await post("journey", journeyDocument, {
        id: journey,
        draft: objectOf(draft),
        supports: supportsFor(supports),
      })) as JourneyAnswer;
    },
  };
}

/** The request's headers: JSON's, then the host's, a host header replacing ours of the same name. */
function headersFor(option: HeadersOption): Record<string, string> {
  const own = typeof option === "function" ? option() : (option ?? {});
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
  };
  for (const [name, value] of Object.entries(own)) {
    const lower = name.toLowerCase();
    for (const ours of Object.keys(headers)) {
      if (ours === lower) delete headers[ours];
    }
    headers[name] = value;
  }
  return headers;
}

/** The response's status as a number, or 0 where the fetch handed none. */
function statusOf(response: { status: unknown }): number {
  return typeof response.status === "number" ? response.status : 0;
}

/**
 * The error a response's `errors` is rejected with: the first error that
 * carries a known code decides the kind; with none, it is a transport error.
 */
function errorFor(errors: readonly unknown[], status: number): JourneyError {
  const codes = errors.map(codeOf);
  for (const code of codes) {
    const kind = code === null ? undefined : kinds[code];
    if (kind !== undefined) return new JourneyError(kind, messages[kind] ?? kind);
  }
  const named = codes.find((code): code is string => code !== null && isCodeShaped(code));
  return new JourneyError(
    "transport",
    named === undefined
      ? `the server answered HTTP status ${status} with an error that carries no code`
      : `the server answered HTTP status ${status} with the error code ${named}`,
  );
}

/** An error's `extensions.code`, or null where it carries none. */
function codeOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const { extensions } = error as { extensions?: unknown };
  if (typeof extensions !== "object" || extensions === null) return null;
  const { code } = extensions as { code?: unknown };
  return typeof code === "string" ? code : null;
}

/**
 * True for a code written the way riddler_graphql writes its own, capitals,
 * digits and underscores. Only such a code is named in a message, so nothing
 * else a server put in `code` is carried into an error.
 */
function isCodeShaped(code: string): boolean {
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(code);
}

/** `value` when it is a plain object, else `{}`: responses and a draft are always an object. */
function objectOf(value: Responses | null | undefined): Responses {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
}
