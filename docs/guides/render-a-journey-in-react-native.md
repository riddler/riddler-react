# Render a Journey in a React Native app

This guide draws a branch-library onboarding Journey in a React Native app
with the package's React Native components and its built-in transport.

You need a server that answers riddler_graphql 0.2.0 or later, and React
Native 0.79 or later (for an older one, see
[An older React Native](older-react-native.md)).

## Resume the Journey

Import from `@riddler/react/native`. Give the transport the server's GraphQL
endpoint, and give `Journey` the Journey's id, or a `start` with a Path and a
scope.

<!-- sample: native-start.tsx -->

```tsx
import { graphqlTransport, Journey } from "@riddler/react/native";

const transport = graphqlTransport({ url: "https://library.example/api/graphql" });

export function BranchOnboarding({ journey }: { journey: string }) {
  return (
    <Journey
      transport={transport}
      journey={journey}
      baseUrl="https://library.example"
      backLabel="Previous"
    />
  );
}
```

`Journey` resumes the Journey and draws each screen the server answers with
the React Native default components: `Text`, `Image`, `View`, `Pressable`,
`TextInput` and `Switch`, with their accessibility props. A link is opened
through `Linking`, and only when its `href` is an `https:` URL or a
host-relative one resolved against `baseUrl`. While the app is in the
background or inactive, a waiting Journey is not read again; it is read once
when the app is active again.

## Change what the component shows

The React Native `Journey` takes the hook's options and four of the DOM
`Journey`'s props, with the same defaults: `unknownText`, `backLabel`,
`progressLabel` and `heldText` (see
[Render a Journey in a React app](render-a-journey-in-react.md#change-what-the-component-shows)).
It takes no `className`. Nothing is styled on React Native but:

- a `row`, which lays its elements out side by side with its `align` and
  `justify`;
- a row's element, which takes its `weight` as `flex` where a default
  component draws it; your own component reads `element.weight` itself;
- an `image` and a `divider`, which draw at the sizes
  [below](#what-the-image-and-divider-defaults-draw).

For any other look, replace or wrap a default component (see
[Draw your own element types and replace a default](draw-your-own-element-types.md)).

`baseUrl`, `timeZone` and `zoneOffset` work as on the DOM: they are read by
the default components `Journey` draws, not by `useJourney`.

`polling` changes the three numbers a waiting Journey is read again on, in
milliseconds, on `Journey` and on `useJourney`:

| Number | What it sets | Where absent |
|---|---|---|
| `floorMs` | the shortest wait the server's hint is held to | 1000 |
| `capMs` | the longest wait the server's hint is held to | 30000 |
| `nullHintMs` | the wait where the hint is null | 3000 |

Keep them fixed while a Journey is on the screen, for the reason
[the React guide](render-a-journey-in-react.md#change-how-often-a-waiting-journey-is-read)
gives.

## What the image and divider defaults draw

An `image` takes its style from its `size`:

| `size` | Width | Height |
|---|---|---|
| `icon` | 24 | 24 |
| `avatar` | 48 | 48 |
| `small` | full | 120 |
| `medium`, none, or any other | full | 200 |
| `large` | full | 320 |
| `banner` | full | a third of the width |

Its `fit` is the `resizeMode`: `cover` where it says so, and `contain` where
it says `contain`, any other name or nothing. A `divider` is a full-width
line, `StyleSheet.hairlineWidth` high, in mid grey (`#808080`).

In a `row`, give an image or a divider a `weight` in the document, and give
one to a `group` that holds either: it then takes its share of the row.
An `icon` and an `avatar` need none. Any other image, and a divider, without
one:

- directly in the row and with no finding, takes the row's whole width: an
  element beside it that has a `weight` is left no width, and one that has a
  width and no `weight` makes the row run past its edge;
- with a finding beside it, or inside a `group` with no `weight`, is only as
  wide as the finding, or as the group's title, its findings or its other
  elements, and has no width where none of these has one. A `banner` takes
  the row's whole width there too.

To draw either one another way, pass your own component for `image` or
`divider` in `components`; it replaces the default, style included.

## What the question defaults draw

React Native's core has no date or time picker, slider or stepper, and the
package takes no dependency for one. So a `date`, a `time` and a `datetime`
are typed as text in riddler's format, and the `slider` and `stepper` styles
draw a `TextInput` with the format's keyboard. A choice question's styles
and its `searchable` hint draw the same plain list of options. If you want a
native picker, register your own component for the question type.

A `secret_question` is a `TextInput` with `secureTextEntry`, and is empty
again after every submit the transport was called for.

## Draw the other states

As on the DOM, `Journey` draws nothing for loading, a waiting answer it is
polling, done, a refusal or a failure. Read the status from the `useJourney`
that `@riddler/react/native` exports, and lay the screen out yourself, with
each question held by the `useQuestion` it exports too, as
[the React guide](render-a-journey-in-react.md#draw-loading-waiting-done-refused-and-failed)
shows.

## Result

Staff at the branch see each onboarding screen drawn with React Native's own
primitives, styled only where a row lays out its elements and where an image
or a divider takes its size.
