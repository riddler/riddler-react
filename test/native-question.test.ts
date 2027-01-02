// @vitest-environment jsdom

// `useQuestion` from the React Native binding, on a screen the host lays out
// over its own `TextInput`, drawn by react-native-web (`question-suite.ts`
// holds the tests).

import { createElement } from "react";
import { TextInput } from "react-native";
import { describe } from "vitest";
import { Journey, useJourney, useQuestion } from "../src/native/index.js";
import { questionSuite } from "./question-suite.js";

describe("useQuestion in the React Native binding", () => {
  questionSuite({
    Journey,
    useJourney,
    useQuestion,
    Input: ({ value, onText }) => createElement(TextInput, { value, onChangeText: onText }),
  });
});
