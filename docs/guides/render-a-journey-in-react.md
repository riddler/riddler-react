# Render a Journey in a React app

This guide draws a patron registration Journey in a React DOM app with the
package's own components and its built-in transport, then changes what those
components show and draws the states they leave to the host.

You need a server that answers riddler_graphql 0.2.0 or later, and React 18.2
or 19.

## Start or resume the Journey

Build a transport for the server's GraphQL endpoint and hand it to `Journey`,
with `start` (a Path and the scope to start it under) or with `journey` (the
id of a Journey already started).

<!-- sample: react-start.tsx -->

```tsx
import { graphqlTransport, Journey } from "@riddler/react";

const transport = graphqlTransport({ url: "/api/graphql" });

export function PatronRegistration() {
  return (
    <Journey
      transport={transport}
      start={{ path: "patron_registration", scope: { kind: "branch", id: "central" } }}
    />
  );
}

export function ResumedRegistration({ journey }: { journey: string }) {
  return <Journey transport={transport} journey={journey} />;
}
```

`Journey` starts or resumes the Journey, draws each screen the server
answers with one unstyled default component per element type, sends the
visitor's responses when a button is pressed, and draws Back where the
screen offers it. Every request names the sets of element types the client
draws in `supports`, `riddler.screens/2` first.

## Send your own headers

`graphqlTransport` posts each request with the `fetch` you pass, or the
global one. `headers` is a value, or a function called for each request, so
a header it reads is the one in force when the request leaves.

<!-- sample: react-headers.ts -->

```ts
import { graphqlTransport } from "@riddler/react";
import { currentSession } from "./support-session";

export const transport = graphqlTransport({
  url: "/api/graphql",
  headers: () => ({ "x-library-session": currentSession() }),
});
```

If your app already has a GraphQL client, you can give `Journey` an adapter
over it instead: see [Supply your own transport](supply-your-own-transport.md).

## Change what the component shows

`Journey` takes the hook's options and five props of its own. Each is
optional, and each replaces a class or a default text:

| Prop | What it changes | Where absent |
|---|---|---|
| `className` | classes added to the screen's own `riddler-screen`, on its root `section` | the screen's own class alone |
| `unknownText` | the notice on a screen holding an element the client does not draw | "Part of this screen cannot be shown here, so it cannot be sent." |
| `backLabel` | the Back control's text | "Back" |
| `progressLabel` | the accessible name of the progress bar | "Progress" |
| `heldText` | what a `secret_question` presented with `held` true shows | "A value is held." |

Three of the hook's options are read by the default components `Journey`
draws, and not by `useJourney` itself:

- `baseUrl` is the origin a host-relative image `src` or link `href`, one
  opening on a single `/`, is resolved against. Where it is absent, or is not
  an `https:` URL, such an image or link is not drawn.
- `timeZone` and `zoneOffset`, passed together, set the zone a datetime
  question is shown and sent in. `zoneOffset` is handed a wall time and the
  zone's name and answers that zone's offset at that wall time in whole
  minutes east of UTC; for a wall time the zone skips or passes twice, it
  answers the offset in force before the change. Where either is absent, the
  device's own zone is used. The package reads no locale data, so the offset
  comes from you.

<!-- sample: react-props.tsx -->

```tsx
import { graphqlTransport, Journey } from "@riddler/react";

const transport = graphqlTransport({ url: "/api/graphql" });

export function BranchRegistration({ journey }: { journey: string }) {
  return (
    <Journey
      transport={transport}
      journey={journey}
      className="patron-form"
      backLabel="Previous"
      progressLabel="Registration progress"
      heldText="Your PIN is set."
      unknownText="Part of this screen needs the library's app."
      baseUrl="https://library.example"
      timeZone="America/Phoenix"
      zoneOffset={() => -420}
    />
  );
}
```

The branch in this sample is in a zone whose offset does not change through
the year, so `zoneOffset` answers one value.

Every default component carries a fixed class, `riddler-` and its type
(`riddler-heading`, `riddler-text-question`), and `data-riddler-*`
attributes your stylesheet can select on; no stylesheet ships. To set a
`row`'s elements side by side, see [Lay out a row](lay-out-a-row.md).

## Draw loading, waiting, done, refused and failed

`Journey` draws a screen. For a waiting answer the server gives because the
client does not draw the screen's element types, it draws the notice alone.
For loading, a waiting answer it is polling, done, a refusal and a failure
it draws nothing.

To show those states, read the status from `useJourney` and lay the screen
out yourself, calling the handle's `submit`, `back` and `setResponse`:

<!-- sample: react-states.tsx -->

```tsx
import { graphqlTransport, useJourney } from "@riddler/react";
import { RegistrationScreen } from "./support-registration-screen";

const transport = graphqlTransport({ url: "/api/graphql" });

export function Registration({ journey }: { journey: string }) {
  const handle = useJourney({ transport, journey });
  switch (handle.status) {
    case "idle":
    case "loading":
      return <p>Loading your registration.</p>;
    case "waiting":
      return <p>Your library card is being prepared.</p>;
    case "done":
      return <p>You are registered. Welcome to the library.</p>;
    case "refused":
      return <p>This registration cannot be opened.</p>;
    case "failed":
      return <p>Something went wrong. Try again in a moment.</p>;
    case "screen":
      return <RegistrationScreen handle={handle} />;
  }
}
```

In a screen you lay out, hold each question with
`useQuestion(handle, element)`, which answers its `value` and a `setValue`: a
`secret_question` is sent from that hook while it is mounted for it, hidden by
a `Suspense` or an `Activity` or not, and `setResponse` alone does not hold
one.

The text for each state is yours. A waiting Journey is read again after the
server's retry hint, held to at least 1000 ms and at most 30000 ms, or after
3000 ms where the hint is null, until it answers a screen, done or a
refusal; it is not read while the page is hidden, and is read once when it
is shown again. The handle's
`blocked` is true for the waiting answer given because the client does not
draw the screen's types, which is not read again. A Journey that does not
exist and one the visitor may not see are both `refused`.

## Change how often a waiting Journey is read

Pass `polling` to `Journey` or to `useJourney` to change any of those three
numbers. Each is in milliseconds and optional:

| Number | What it sets | Where absent |
|---|---|---|
| `floorMs` | the shortest wait the server's hint is held to | 1000 |
| `capMs` | the longest wait the server's hint is held to; it wins over a `floorMs` above it | 30000 |
| `nullHintMs` | the wait where the hint is null, held to neither of the others | 3000 |

<!-- sample: react-polling.tsx -->

```tsx
import { graphqlTransport, Journey } from "@riddler/react";

const transport = graphqlTransport({ url: "/api/graphql" });

export function CardPrinting({ journey }: { journey: string }) {
  return (
    <Journey transport={transport} journey={journey} polling={{ floorMs: 2000, capMs: 10000 }} />
  );
}
```

A number that is negative or not finite is replaced by its default. The
numbers are compared by value, so an object written inline, as here, does
not restart the Journey when your component renders again. Keep the numbers
themselves fixed while a Journey is on the page: when one changes, the
Journey is asked for again, and what the visitor has typed and not sent is
lost.

## Result

The patron sees each registration screen as the server presents it, with
your classes, your texts and your stylesheet, and your app shows its own
words for the states between screens.

Next: [Draw your own element types and replace a default](draw-your-own-element-types.md).
