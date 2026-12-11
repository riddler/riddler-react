// What the React Native binding's tests share: the Journey fixtures under
// test/fixtures/journeys/, read unchanged, a transport whose calls are
// recorded, and screens written in the same two domains for what the
// recorded endpoint does not present.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "@testing-library/react";
import type { JourneyElement } from "../src/core/elements.generated.js";
import type { JourneyAnswer, JourneyPayload } from "../src/core/envelope.js";
import type { JourneyTransport } from "../src/core/transport.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const fixturesDir = join(process.cwd(), "test", "fixtures", "journeys");

/** The `data` of a fixture's recorded response: its one root field. */
export function fixture<T>(file: string): T {
  const text = readFileSync(join(fixturesDir, file), "utf8");
  const data = (JSON.parse(text) as { data: Record<string, T> }).data;
  return Object.values(data)[0] as T;
}

export type Screen = Extract<JourneyAnswer, { __typename: "JourneyScreen" }>;

/** The answer a fixture holds, whether it is a read's answer or a move's payload; null where it holds none. */
export function answerOf(file: string): JourneyAnswer | null {
  const text = readFileSync(join(fixturesDir, file), "utf8");
  const parsed = JSON.parse(text) as { data?: Record<string, unknown> };
  if (parsed.data === undefined) return null;
  const root = Object.values(parsed.data)[0] as Record<string, unknown> | null;
  if (root === null) return null;
  return (root.__typename === undefined ? root.answer : root) as JourneyAnswer | null;
}

export interface Recorded {
  operation: string;
  request: Record<string, unknown>;
}

/** A transport that answers `read` with `answer`, and a move with `payload`, and records every call. */
export function transportFor(answer: JourneyAnswer, payload?: JourneyPayload) {
  const calls: Recorded[] = [];
  const settle = (operation: string, value: unknown) => (request: Record<string, unknown>) => {
    calls.push({ operation, request });
    return Promise.resolve(value);
  };
  const moved: JourneyPayload = payload ?? { journey: "journey-1", answer, findings: [] };
  const transport = {
    start: settle("start", moved),
    read: settle("read", answer),
    submit: settle("submit", moved),
    back: settle("back", moved),
  } as unknown as JourneyTransport;
  return { transport, calls, of: (op: string) => calls.filter((call) => call.operation === op) };
}

export async function settled(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

/** A screen of `elements` under `key`, with `outcomes`, `back` and `progress`. */
export function screenWith(
  elements: unknown[],
  options: {
    key?: string;
    title?: string | null;
    outcomes?: string[];
    back?: boolean;
    progress?: { step: number; of: number } | null;
  } = {},
): Screen {
  return {
    __typename: "JourneyScreen",
    screen: { key: options.key ?? "patron_details", title: options.title ?? null },
    elements: elements as JourneyElement[],
    moves: { outcomes: options.outcomes ?? ["details_submitted"], back: options.back ?? false },
    progress: options.progress ?? null,
    hash: null,
  };
}
