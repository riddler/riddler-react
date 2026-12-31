# Choose an import path

`@riddler/react` is one package with three entry points. Import from the one
that matches what your code renders with.

| Import | Use it in | What it adds |
|---|---|---|
| `@riddler/react` | a React DOM app | `useJourney`, `useQuestion`, `Journey`, `defaultComponents` drawn as plain HTML, and the types `ComponentMap`, `ElementProps`, `JourneyHandle` and `UseJourneyOptions` |
| `@riddler/react/native` | a React Native app | the same names, with React Native default components |
| `@riddler/react/core` | code that does not render with React | the element and envelope types, `JourneyTransport`, `JourneyError`, `graphqlTransport`, and the Journey's state machine: `createJourneyMachine` and the types `JourneyMachine`, `JourneyMachineOptions`, `JourneySnapshot` and `PollingOptions` |

Each binding re-exports every name the core exports, so a React app imports
from its binding alone.

The core imports nothing from React, React Native, the DOM or a server
runtime's own modules. `react` and `react-native` are optional peers, so an
app installs only the one it renders with, and a module that imports only
from `@riddler/react/core` needs neither. A transport built in such a module
can be shared by a web app and a React Native app:

<!-- sample: core-transport.ts -->

```ts
import { graphqlTransport, type JourneyTransport } from "@riddler/react/core";

export const transport: JourneyTransport = graphqlTransport({
  url: "https://library.example/api/graphql",
});
```

## Run a Journey with no React

`createJourneyMachine` is what `useJourney` is built on. A host with no
React builds one for each Journey, subscribes to it, and draws each state it
is told of:

<!-- sample: core-journey.ts -->

```ts
import {
  createJourneyMachine,
  type JourneyMachine,
  type JourneySnapshot,
} from "@riddler/react/core";
import { transport } from "./core-transport";

/** Draws one state of the Journey: your own code, over whatever you draw with. */
type Draw = (snapshot: JourneySnapshot, machine: JourneyMachine) => void;

function open(draw: Draw) {
  const machine = createJourneyMachine({
    transport,
    // The element types your code draws. Any other blocks the screen it is on.
    draws: [
      "heading",
      "text",
      "image",
      "divider",
      "text_question",
      "choice_question",
      "boolean_question",
      "secret_question",
      "group",
      "row",
      "button",
    ],
  });
  // Called after every change, until `stop` is called.
  const stop = machine.subscribe(() => draw(machine.getSnapshot(), machine));
  return { machine, stop };
}

export function registerPatron(draw: Draw) {
  const opened = open(draw);
  void opened.machine.start({
    path: "patron_registration",
    scope: { kind: "branch", id: "central" },
  });
  return opened;
}

export function resumeRegistration(journey: string, draw: Draw) {
  const opened = open(draw);
  void opened.machine.resume(journey);
  return opened;
}
```

- **Read the state from `getSnapshot`.** `status` says where the Journey is,
  `answer` is the screen, waiting or done answer to draw, and
  `elementFindings` and `screenFindings` hold the findings the last start,
  submit or back was answered with. `journey` is the id to pass to `resume`
  later.
- **Move with `submit` and `back`.** `submit(outcome, responses)` takes one of
  the screen's `moves.outcomes` and the responses keyed by element key. The
  machine hands the responses to the transport and keeps none of them, so
  what a visitor has typed is your code's to hold. `back()` moves only where
  the screen's `moves.back` is true.
- **Name in `draws` only what you draw.** A screen holding an element of any
  other type has `blocked` true, and its submit is ignored; `back` still
  works.
- **Stay subscribed while you wait.** A waiting Journey is polled only while
  something subscribes to the machine, so none is polled before the first
  `subscribe` or after the last subscriber has called the function
  `subscribe` answered. The `polling` option changes the three numbers a poll
  is timed by: `floorMs`, `capMs` and `nullHintMs`, in milliseconds.
- **Pause in the background.** The machine cannot see a page or an app being
  hidden. Call `pausePolling` when yours is, and `resumePolling` when it
  returns.

## What is always imported from the core

Two things are always written against `@riddler/react/core`, whichever
binding draws them:

- a module augmentation that adds your own element types to `HostElements`
  (see [Draw your own element types and replace a default](draw-your-own-element-types.md));
- a transport adapter over your own GraphQL client (see
  [Supply your own transport](supply-your-own-transport.md)).
