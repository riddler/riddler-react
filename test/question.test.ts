// @vitest-environment jsdom

// `useQuestion` from the React DOM binding, on a screen the host lays out
// over its own `input` (`question-suite.ts` holds the tests).

import { createElement } from "react";
import { describe } from "vitest";
import { Journey, useJourney, useQuestion } from "../src/react/index.js";
import { questionSuite } from "./question-suite.js";

describe("useQuestion in the React DOM binding", () => {
  questionSuite({
    Journey,
    useJourney,
    useQuestion,
    Input: ({ value, onText }) =>
      createElement("input", {
        value,
        onChange: (event: { target: unknown }) => onText((event.target as { value: string }).value),
      }),
  });
});
