# When the client does not know a type

A screen can hold an element of a type your app does not draw: a type a
later riddler adds, or a host's own type your build registers no component
for. This guide says what the visitor sees then, and how you change it.

## What happens

The client draws only the types its registry holds: the package's defaults
and the components you pass. For an element of any other type, at any depth
of a `group` or a `row`:

- the element is not drawn and nothing is guessed at in its place;
- the screen is blocked: `useJourney`'s `blocked` is true, and the core
  refuses a submit of the screen before the transport is called, whatever a
  button component does;
- `Journey` draws a notice, "Part of this screen cannot be shown here, so it
  cannot be sent.", and every button disabled;
- Back stays available where the screen offers it (`moves.back` is true), so
  the visitor is not stranded; only a submit is blocked.

A server fits each answer to the sets of element types the client names in
`supports`. A screen holding a type in no set the client names is answered
instead as a waiting answer whose `reason` is `unsupported_elements`.
`Journey` shows it with the same notice; it carries no Back, and the client
does not read it again, since asking with the same sets answers the same.

These rules live in the core and the hook, so a component you register in
place of a default cannot drop them.

## Change the notice

Pass `unknownText` to `Journey`, on the DOM or on React Native, as
[Render a Journey in a React app](render-a-journey-in-react.md#change-what-the-component-shows)
shows. A host that lays out its own screen reads `blocked` from
`useJourney` and draws its own notice.

## Draw the type

- A type of your own: register a component for it and name its set (see
  [Draw your own element types and replace a default](draw-your-own-element-types.md)).
- A type riddler adds: it is drawn once this package carries it (see
  [When riddler adds an element type](when-riddler-adds-an-element-type.md)).
