# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Entries for unreleased work are not written here directly. Each change drops a
fragment in [`changelog.d/`](changelog.d/README.md); the fragments are assembled
into a version section at release. See that README for the format and for when a
change warrants an entry at all.

## [Unreleased]

Nothing is written under this heading. Unreleased work is the fragments in
`changelog.d/`; a release prep assembles them into a version section below this
one.

## [0.1.0] 2026-12-11

The first release: `@riddler/react`, which draws a Riddler Journey in a React
host. The root entry point is the React DOM binding, `@riddler/react/native` the
React Native binding and `@riddler/react/core` the headless core both share:
the element and envelope types, the transport seam, the built-in transport on
plain `fetch` and the Journey state the hook holds. The client draws what the
server answers and sends what the visitor submits; no engine and no condition
evaluation run on the device, and the package has no runtime dependency, with
`react` and `react-native` optional peers. The element types are generated from
riddler's presented-answer schema as the `riddler-ex` repository holds it at its
`v0.10.0` tag, and the GraphQL documents are checked against riddler_graphql's
schema definition at that repository's `v0.2.0` tag; this repository's
`vendor/vendored.json` records the commit and the sha256 of each vendored file.
The headless core was also run under the Hermes command-line VM and agreed with
Node; that is evidence about the engine family React Native uses, not a run on
the engine build an application ships.

### Added

- `JourneyAnswer`, `JourneyPayload`, `JourneyFinding` and `JourneyScopeInput`: the Journey envelope riddler_graphql 0.2.0 answers, in GraphQL's spelling, with every field the schema declares nullable typed `| null` and none optional.
- `JourneyTransport`, the seam the core reaches a server through, with `start`, `read`, `submit`, `back` and an optional `draft`, each handed the sets of element types the client names in `supports`; `JourneyError`, the one error a transport rejects with, by `kind`; `Responses`; and `JourneyStatus`, the seven statuses of a Journey.
- `@riddler/react` draws every element type riddler presents with an unstyled default component, exported as `defaultComponents`; each draws plain HTML with a `riddler-` class and `data-riddler-*` attributes, and no stylesheet ships.
- The `Journey` component lays out a screen: its title, its progress, the findings beside the elements they name and the rest above the screen, the notice and disabled buttons of a blocked screen, and Back where the screen offers it, Back staying enabled on a blocked screen.
- `Journey` takes `className`, `unknownText`, `backLabel`, `progressLabel` and `heldText`, each replacing a class or a default text.
- An image or a link whose URL is host-relative is drawn resolved against the `baseUrl` option, which must be an `https:` URL; an image is otherwise drawn only from an `https:` or `data:` URL, and a link only to an `https:` URL.
- A datetime question sends the wall time picked with the device zone's offset, or with the offset a host's `zoneOffset` answers for its `timeZone`.
- `useJourney`, from `@riddler/react` and from `@riddler/react/native`, starts or resumes a Journey over a transport and answers its status, its answer, its findings, whether its screen is blocked, and `submit`, `back` and `setResponse`.
- The component registry: the host's `components` are merged over the package's defaults, a host's own element type is drawn once a component is registered for it, and any default may be replaced; an element of a type the registry does not hold blocks its screen, whatever a replacement component does.
- Every request names `riddler.screens/2` and then each set the host passes in `sets`, in `supports`.
- What a visitor types is held by each question's own hook, outside the Journey's state; a secret question's value is sent only in a submit and is cleared after it, and `drafts: true` sends a draft of the other questions as the visitor types.
- In `@riddler/react`, a waiting Journey is not polled while the page is hidden, and is read once when the page is shown again.
- A waiting Journey is read again after the server's `retryAfterMs`, held to at least 1000 ms and at most 30000 ms, or after 3000 ms where the hint is null, one read at a time; polling stops on a screen, done, a refusal or when nothing subscribes, and a binding can pause it while the page or the app is in the background and resume it with one read at once.
- A waiting answer whose `reason` is `unsupported_elements` is never polled and is shown blocked, with the notice a blocked screen carries.
- A read of a waiting Journey that fails in transit, a poll or the host's own, keeps the waiting answer and polls again on its hint.
- A Journey re-presents its drawn screen against what the visitor has typed but not sent, when the host turns drafts on with `drafts: true`: the response of every secret question on the screen is left out of the draft, one draft is in flight at a time and the latest wins, a submit or a back is never held behind one and wins over its answer, and a draft that fails shows nothing, a Journey answering `DRAFT_NOT_SUPPORTED` having drafts turned off for the rest of it.
- `RiddlerElement`, `JourneyElement` and `HostElements`: the element types riddler 0.10.0 presents, generated from its presented-answer schema, with a group's and a row's `elements` typed as the same union and every field in riddler's spelling.
- `graphqlTransport({ url, fetch, headers })`, the built-in `JourneyTransport` for riddler_graphql on plain `fetch` with no GraphQL client library: it names `riddler.screens/2` and the host's sets in `supports` on every request, always sends responses and a draft as an object, and rejects with a `JourneyError` of kind `refused`, `invalid_scope`, `draft_not_supported` or `transport` that never carries the request.
- A submit or a back that fails in transit keeps the drawn screen, so the visitor can send it again.
- `@riddler/react/native` exports `defaultComponents`, React Native defaults for `heading`, `text`, `image`, `divider`, `link`, `button`, `group` and `row`, drawn with `Text`, `Image`, `View` and `Pressable` and their `accessibilityRole`, `accessibilityLabel`, `accessibilityHint` and `accessibilityState`; nothing is styled but a `row`, laid out as a row with its `align` and `justify`, and a row's element, which takes its `weight` as `flex`.
- `@riddler/react/native` exports `Journey`, which draws a screen's title, its progress, its findings, the elements and Back, and on a screen holding an element it does not draw shows the notice, draws every button disabled and keeps Back; it takes `unknownText`, `backLabel`, `progressLabel` and `heldText`, and no `className`.
- A link in `@riddler/react/native` is opened through `Linking`, and only when its `href` is an `https:` URL or a host-relative one resolved against `baseUrl`.
- In `@riddler/react/native`, a waiting Journey is not polled while the app is in the background or inactive, and is read once when it is active again.
- `defaultComponents` from `@riddler/react/native` draws the four question types: a `text_question` on a `TextInput` whose keyboard follows its format, a `choice_question` as a radio or checkbox `Pressable` per option with its description, a `boolean_question` on a `Switch`, and a `secret_question` on a `TextInput` with `secureTextEntry`, autocorrect and autocapitalize off, empty again after every submit; each draws its findings beside it, and a screen holding them no longer takes the fallback.
- A datetime question in `@riddler/react/native` is typed as a wall time and sent as the instant it is in the device's zone, or in the host's where `timeZone` and `zoneOffset` are both passed.
- A screen holding an element of a type the client does not draw, at any depth of a `group` or a `row`, is blocked: its submit is refused before the transport is called, and Back stays available where `moves.back` is true.
- Every answer passes hand-written guards on the envelope and on each element's `type` before it is drawn; one that fails them puts the Journey in `failed` with a `JourneyError` of kind `transport`, and nothing is thrown into the host.

### Changed

- `ComponentMap` is typed per element type: each of riddler's types, and each type a host adds to `HostElements`, takes a function, `memo` or class component written for its own element and refuses one written for another type's. A `ComponentMap` literal naming a type that neither riddler's types nor `HostElements` hold does not compile, and one that leaves a type `undefined` does not compile under `exactOptionalPropertyTypes`; at run time the registry draws a component under any type a host passes.

### Security

- A screen answer holding a `secret_question` that carries a `value`, at any depth of a `group` or a `row`, fails the guards and puts the Journey in `failed`, so a secret the server should never send is never drawn.
- The error a Journey keeps after a transport rejects is always one the core builds from the rejection's kind and message, so a `cause` or any other field a transport adapter attached, such as the request it sent, is never kept.
