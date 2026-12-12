# Choose an import path

`@riddler/react` is one package with three entry points. Import from the one
that matches what your code renders with.

| Import | Use it in | What it adds |
|---|---|---|
| `@riddler/react` | a React DOM app | `useJourney`, `Journey`, `defaultComponents` drawn as plain HTML, and the types `ComponentMap`, `ElementProps`, `JourneyHandle` and `UseJourneyOptions` |
| `@riddler/react/native` | a React Native app | the same names, with React Native default components |
| `@riddler/react/core` | code that renders nothing | the element and envelope types, `JourneyTransport`, `JourneyError` and `graphqlTransport` |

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

Two things are always written against `@riddler/react/core`, whichever
binding draws them:

- a module augmentation that adds your own element types to `HostElements`
  (see [Draw your own element types and replace a default](draw-your-own-element-types.md));
- a transport adapter over your own GraphQL client (see
  [Supply your own transport](supply-your-own-transport.md)).
