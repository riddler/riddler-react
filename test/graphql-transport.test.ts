// The built-in transport, driven through a fake fetch. The recorded and
// hand-written answers under test/fixtures/journeys/ are its server: each
// entry of `fixtures.json` is asked for by the operation it was recorded
// from, and the fake fetch answers with that file. The rest of the suite
// answers by hand what no fixture holds: a status outside 2xx, a network
// failure, a body that is not a GraphQL response.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  goBackDocument,
  journeyDocument,
  startJourneyDocument,
  submitJourneyDocument,
} from "../src/core/graphql-documents.js";
import { graphqlTransport } from "../src/core/graphql-transport.js";
import { supportsFor } from "../src/core/journey.js";
import { JourneyError, type JourneyTransport } from "../src/core/transport.js";

const fixturesDir = new URL("fixtures/journeys/", import.meta.url);
const url = "https://library.example.com/api/graphql";

interface Entry {
  file: string;
  operation: "journey" | "startJourney" | "submitJourney" | "goBack";
  supports: string[] | null;
}

const index = JSON.parse(readFileSync(fileURLToPath(new URL("fixtures.json", fixturesDir)), "utf8"))
  .fixtures as Entry[];

function fixture(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(fileURLToPath(new URL(file, fixturesDir)), "utf8"));
}

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  query: string;
  variables: Record<string, unknown>;
}

type Answer = { status?: number; body?: unknown; json?: () => Promise<unknown> } | Error;

/** A fetch that records each request and answers it from `answer`. */
function fakeFetch(answer: (sent: Sent) => Answer) {
  const sent: Sent[] = [];
  const fetch = async (
    to: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ) => {
    const { query, variables } = JSON.parse(init.body);
    const request = { url: to, method: init.method, headers: init.headers, query, variables };
    sent.push(request);
    const reply = answer(request);
    if (reply instanceof Error) throw reply;
    const status = reply.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: reply.json ?? (async () => reply.body),
    };
  };
  return { fetch, sent };
}

const scope = { kind: "branch", id: "central" };

/** Asks `transport` for `entry` by the operation it was recorded from. */
function ask(transport: JourneyTransport, entry: Entry): Promise<unknown> {
  const sets = (entry.supports ?? []).filter((name) => name !== "riddler.screens/2");
  const supports = supportsFor(sets);
  switch (entry.operation) {
    case "journey":
      if (entry.file.includes("draft")) {
        return (transport.draft as NonNullable<JourneyTransport["draft"]>)({
          journey: "journey-1",
          draft: { card_type: "family" },
          supports,
        });
      }
      return transport.read({ journey: "journey-1", supports });
    case "startJourney":
      return transport.start({ path: "patron_registration", scope, supports });
    case "submitJourney":
      return transport.submit({
        journey: "journey-1",
        screen: "patron_details",
        outcome: "next",
        responses: {},
        supports,
      });
    case "goBack":
      return transport.back({ journey: "journey-1", screen: "patron_details", supports });
  }
}

const documents = {
  journey: journeyDocument,
  startJourney: startJourneyDocument,
  submitJourney: submitJourneyDocument,
  goBack: goBackDocument,
};

/** The kind each error code riddler_graphql answers is rejected with. */
const kindOf: Record<string, string> = {
  NO_SUCH_JOURNEY: "refused",
  INVALID_JOURNEY_SCOPE: "invalid_scope",
  DRAFT_NOT_SUPPORTED: "draft_not_supported",
};

function codesIn(body: Record<string, unknown>): string[] {
  const errors = (body.errors ?? []) as { extensions?: { code?: string } }[];
  return errors.map((error) => error.extensions?.code ?? "");
}

async function rejection(promise: Promise<unknown>): Promise<JourneyError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof JourneyError) return error;
    throw new Error(`rejected with something other than a JourneyError: ${String(error)}`);
  }
  throw new Error("settled instead of rejecting");
}

/** Every string an error carries: its message, its name, its kind and any field of its own. */
function everythingIn(error: JourneyError): string {
  const own = Object.getOwnPropertyNames(error).map((name) =>
    String((error as unknown as Record<string, unknown>)[name]),
  );
  return [error.message, error.name, error.kind, String(error), ...own].join("\n");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the recorded answers", () => {
  it("index the four operations and every code the transport maps", () => {
    const operations = new Set(index.map((entry) => entry.operation));
    expect([...operations].sort()).toEqual(["goBack", "journey", "startJourney", "submitJourney"]);
    const codes = new Set(index.flatMap((entry) => codesIn(fixture(entry.file))));
    expect([...codes].sort()).toEqual(Object.keys(kindOf).sort());
  });

  for (const entry of index) {
    it(`${entry.file}: asked for by ${entry.operation}, settled as the server answered`, async () => {
      const body = fixture(entry.file);
      const { fetch, sent } = fakeFetch(() => ({ body }));
      const transport = graphqlTransport({ url, fetch });
      const outcome = ask(transport, entry);

      const codes = codesIn(body);
      if (codes.length > 0) {
        const error = await rejection(outcome);
        expect(error.kind).toBe(kindOf[codes[0] as string]);
      } else {
        const data = body.data as Record<string, unknown>;
        await expect(outcome).resolves.toEqual(data[entry.operation]);
      }

      expect(sent).toHaveLength(1);
      const [request] = sent as [Sent];
      expect(request.url).toBe(url);
      expect(request.method).toBe("POST");
      expect(request.headers["content-type"]).toBe("application/json");
      expect(request.query).toBe(documents[entry.operation]);
      if (entry.supports !== null) expect(request.variables.supports).toEqual(entry.supports);
      expect((request.variables.supports as string[])[0]).toBe("riddler.screens/2");
    });
  }

  it("refuses a missing Journey and one the asker may not see with the same error", async () => {
    const errors: JourneyError[] = [];
    for (const file of ["refusal-missing.json", "refusal-outsider.json"]) {
      const body = fixture(file);
      const transport = graphqlTransport({ url, fetch: fakeFetch(() => ({ body })).fetch });
      errors.push(await rejection(transport.read({ journey: "journey-1", supports: [] })));
    }
    const [missing, outsider] = errors as [JourneyError, JourneyError];
    expect(missing.kind).toBe("refused");
    expect(everythingIn(missing)).toBe(everythingIn(outsider));
    expect(Object.getOwnPropertyNames(missing)).toEqual(Object.getOwnPropertyNames(outsider));
  });
});

describe("the request", () => {
  it("names riddler.screens/2 on all four operations and the draft, never omitted", async () => {
    const { fetch, sent } = fakeFetch(() => ({ body: { data: { x: null } } }));
    const transport = graphqlTransport({ url, fetch });
    const none = [] as readonly string[];
    const missing = undefined as unknown as readonly string[];
    for (const supports of [none, missing, ["library.kinds/1"]]) {
      await rejection(transport.start({ path: "p", scope, supports }));
      await rejection(transport.read({ journey: "j", supports }));
      await rejection(
        transport.submit({ journey: "j", screen: "s", outcome: "o", responses: {}, supports }),
      );
      await rejection(transport.back({ journey: "j", screen: "s", supports }));
      await rejection(
        (transport.draft as NonNullable<JourneyTransport["draft"]>)({
          journey: "j",
          draft: {},
          supports,
        }),
      );
    }
    expect(sent).toHaveLength(15);
    for (const request of sent.slice(0, 10)) {
      expect(request.variables.supports).toEqual(["riddler.screens/2"]);
    }
    for (const request of sent.slice(10)) {
      expect(request.variables.supports).toEqual(["riddler.screens/2", "library.kinds/1"]);
    }
  });

  it("sends the variables each document declares", async () => {
    const { fetch, sent } = fakeFetch(() => ({ body: { data: { x: null } } }));
    const transport = graphqlTransport({ url, fetch });
    const supports = ["riddler.screens/2"];
    await rejection(transport.start({ path: "patron_registration", scope, supports }));
    await rejection(transport.read({ journey: "j", supports }));
    await rejection(
      transport.submit({
        journey: "j",
        screen: "s",
        outcome: "next",
        responses: { first_name: "Rosa" },
        supports,
      }),
    );
    await rejection(transport.back({ journey: "j", screen: "s", supports }));
    expect(sent.map((request) => request.variables)).toEqual([
      { path: "patron_registration", scope, supports },
      { id: "j", supports },
      { journey: "j", screen: "s", outcome: "next", responses: { first_name: "Rosa" }, supports },
      { journey: "j", screen: "s", supports },
    ]);
  });

  it("always sends responses and a draft as an object, {} when empty", async () => {
    const { fetch, sent } = fakeFetch(() => ({ body: { data: { x: null } } }));
    const transport = graphqlTransport({ url, fetch });
    const draft = transport.draft as NonNullable<JourneyTransport["draft"]>;
    for (const value of [{}, undefined, null, ["Rosa"]]) {
      const responses = value as unknown as Record<string, unknown>;
      await rejection(
        transport.submit({ journey: "j", screen: "s", outcome: "o", responses, supports: [] }),
      );
      await rejection(draft({ journey: "j", draft: responses, supports: [] }));
    }
    const sentValues = sent.map((request) =>
      "responses" in request.variables ? request.variables.responses : request.variables.draft,
    );
    expect(sentValues).toEqual([{}, {}, {}, {}, {}, {}, {}, {}]);
  });

  it("sends the host's headers, a function read for each request", async () => {
    const { fetch, sent } = fakeFetch(() => ({ body: { data: { x: null } } }));
    let token = "first";
    const transport = graphqlTransport({
      url,
      fetch,
      headers: () => ({ authorization: `Bearer ${token}` }),
    });
    await rejection(transport.read({ journey: "j", supports: [] }));
    token = "second";
    await rejection(transport.read({ journey: "j", supports: [] }));
    expect(sent.map((request) => request.headers.authorization)).toEqual([
      "Bearer first",
      "Bearer second",
    ]);

    const fixed = fakeFetch(() => ({ body: { data: { x: null } } }));
    const withValue = graphqlTransport({
      url,
      fetch: fixed.fetch,
      headers: { "Content-Type": "application/json; charset=utf-8", "x-branch": "central" },
    });
    await rejection(withValue.read({ journey: "j", supports: [] }));
    expect(fixed.sent[0]?.headers).toEqual({
      accept: "application/json",
      "Content-Type": "application/json; charset=utf-8",
      "x-branch": "central",
    });
  });

  it("uses the global fetch when none is passed, read when the request is made", async () => {
    const transport = graphqlTransport({ url });
    const first = fakeFetch(() => ({ body: fixture("registration-details-screens-2.json") }));
    vi.stubGlobal("fetch", first.fetch);
    await transport.read({ journey: "j", supports: [] });
    const second = fakeFetch(() => ({ body: fixture("registration-details-screens-2.json") }));
    vi.stubGlobal("fetch", second.fetch);
    await transport.read({ journey: "j", supports: [] });
    expect(first.sent).toHaveLength(1);
    expect(second.sent).toHaveLength(1);

    vi.stubGlobal("fetch", undefined);
    const error = await rejection(transport.read({ journey: "j", supports: [] }));
    expect(error.kind).toBe("transport");
  });
});

describe("what is rejected as transport", () => {
  const read = (answer: (sent: Sent) => Answer) =>
    rejection(
      graphqlTransport({ url, fetch: fakeFetch(answer).fetch }).read({
        journey: "j",
        supports: [],
      }),
    );

  it("a status outside 2xx, carrying the status, whatever the body says", async () => {
    const error = await read(() => ({ status: 502, body: fixture("refusal-missing.json") }));
    expect(error.kind).toBe("transport");
    expect(error.message).toContain("502");
  });

  it("a network failure", async () => {
    const error = await read(() => new TypeError("Failed to fetch"));
    expect(error.kind).toBe("transport");
  });

  it("a code it does not know, named, and an error with no code", async () => {
    const coded = await read(() => ({
      body: { data: { journey: null }, errors: [{ message: "m", extensions: { code: "ELSE" } }] },
    }));
    expect(coded.kind).toBe("transport");
    expect(coded.message).toContain("ELSE");
    expect(coded.message).toContain("200");

    // riddler_graphql's one uncoded error, for a draft that is not an object.
    const uncoded = await read(() => ({
      body: { data: { journey: null }, errors: [{ message: "draft is not an object" }] },
    }));
    expect(uncoded.kind).toBe("transport");
    expect(uncoded.message).not.toContain("draft is not an object");
  });

  it("a known code behind an unknown one decides the kind", async () => {
    const error = await read(() => ({
      body: {
        data: { journey: null },
        errors: [{ message: "m" }, { message: "n", extensions: { code: "NO_SUCH_JOURNEY" } }],
      },
    }));
    expect(error.kind).toBe("refused");
  });

  it("a null root answer, a body that is not JSON and one that is not a GraphQL response", async () => {
    const answers: Answer[] = [
      { body: { data: { journey: null } } },
      { body: { data: null } },
      { body: {} },
      { body: [] },
      { body: null },
      {
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      },
    ];
    for (const answer of answers) {
      const error = await read(() => answer);
      expect(error.kind).toBe("transport");
      expect(error.message).toContain("200");
    }
  });
});

describe("an error never carries the request", () => {
  const secret = "pin-sentinel-5521";
  const credential = "token-sentinel-7730";

  /** Every way a submit carrying `secret` can fail, the server echoing it back in each. */
  const failures: [string, (sent: Sent) => Answer][] = [
    ["a refusal", () => ({ body: echoed("NO_SUCH_JOURNEY") })],
    ["an invalid scope", () => ({ body: echoed("INVALID_JOURNEY_SCOPE") })],
    ["a draft refused", () => ({ body: echoed("DRAFT_NOT_SUPPORTED") })],
    ["an unknown code", () => ({ body: echoed("ELSE") })],
    ["a code carrying the value", () => ({ body: echoed(`CODE_${secret}`) })],
    ["an uncoded error", () => ({ body: echoed(null) })],
    ["a status outside 2xx", () => ({ status: 500, body: echoed("ELSE") })],
    ["a network failure", () => new Error(`could not send ${secret} with ${credential}`)],
    ["a null root answer", () => ({ body: { data: { submitJourney: null }, echo: secret } })],
    [
      "a body that is not JSON",
      () => ({
        json: async () => {
          throw new SyntaxError(`Unexpected token in ${secret}`);
        },
      }),
    ],
  ];

  function echoed(code: string | null) {
    return {
      data: { submitJourney: null },
      errors: [
        {
          message: `rejected ${secret} for ${credential}`,
          ...(code === null ? {} : { extensions: { code, value: secret } }),
        },
      ],
    };
  }

  for (const [name, answer] of failures) {
    it(`on ${name}`, async () => {
      const { fetch, sent } = fakeFetch(answer);
      const transport = graphqlTransport({
        url,
        fetch,
        headers: () => ({ authorization: credential }),
      });
      const error = await rejection(
        transport.submit({
          journey: "journey-1",
          screen: "library_pin",
          outcome: "next",
          responses: { library_pin: secret },
          supports: [],
        }),
      );
      expect(sent[0]?.variables.responses).toEqual({ library_pin: secret });
      const carried = everythingIn(error);
      expect(carried).not.toContain(secret);
      expect(carried).not.toContain(credential);
      expect(error).not.toHaveProperty("cause");
    });
  }

  it("on a headers function that throws", async () => {
    const { fetch, sent } = fakeFetch(() => ({ body: {} }));
    const transport = graphqlTransport({
      url,
      fetch,
      headers: () => {
        throw new Error(`no session for ${credential}`);
      },
    });
    const error = await rejection(transport.read({ journey: "j", supports: [] }));
    expect(error.kind).toBe("transport");
    expect(everythingIn(error)).not.toContain(credential);
    expect(sent).toHaveLength(0);
  });
});

describe("the source", () => {
  it("imports nothing but the core's own modules", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../src/core/graphql-transport.ts", import.meta.url)),
      "utf8",
    );
    const specifiers = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) expect(specifier).toMatch(/^\.\/[\w-]+\.js$/);
  });
});
