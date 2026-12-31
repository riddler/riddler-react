# @riddler/react

The React presentation layer for Riddler elements: it draws the Journey a
riddler server presents, in a React DOM app or a React Native app, over one
headless core.

One package, three entry points:

| Import | What it is |
|---|---|
| `@riddler/react` | the React DOM binding: `useJourney`, `Journey` and one unstyled default component per element type |
| `@riddler/react/native` | the React Native binding: the same hook and component, with React Native defaults |
| `@riddler/react/core` | the headless core both bindings share: the element and envelope types, the transport seam, the built-in transport and the Journey's state machine, `createJourneyMachine`, for a host with no React |

The client draws what the server answers and sends back the visitor's
moves; no engine and no condition evaluation run on the device. What the
package is, and why, is recorded in
[ADR-0001](docs/adr/0001-what-the-package-is.md).

## Install

No code is published yet: every version on the registry is a 0.0.0
placeholder, and the latest is 0.0.0. When the first real version is
published, the install will be:

```bash
pnpm add @riddler/react@^0.1.0
```

The package has no runtime dependency: `react` and `react-native` are optional
peers, so a host takes on only the one it renders with.

The peer ranges are `react` 18.2 or 19 and `react-native` 0.79 or later. The
React Native floor is 0.79 because Metro, React Native's bundler, reads a
package's `exports` by default from that version, and `@riddler/react/native`
is reached through them.

## Render a Journey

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

[Render a Journey in a React app](docs/guides/render-a-journey-in-react.md)
takes it from there.

## Guides

- [Render a Journey in a React app](docs/guides/render-a-journey-in-react.md)
- [Render a Journey in a React Native app](docs/guides/render-a-journey-in-react-native.md)
- [Choose an import path](docs/guides/choose-an-import-path.md)
- [Supply your own transport](docs/guides/supply-your-own-transport.md)
- [Draw your own element types and replace a default](docs/guides/draw-your-own-element-types.md)
- [Lay out a row in the DOM](docs/guides/lay-out-a-row.md)
- [Keep a secret out of your logs and your crash reporter](docs/guides/keep-a-secret-out-of-your-logs.md)
- [When the client does not know a type](docs/guides/when-the-client-does-not-know-a-type.md)
- [When riddler adds an element type](docs/guides/when-riddler-adds-an-element-type.md)
- [An older React Native](docs/guides/older-react-native.md)

## Contract

**What the package is built against.** The typed surface comes from two
vendored sources, each recorded with its repository, tag, commit and SHA-256
in [`vendor/vendored.json`](vendor/vendored.json):

| Source | Tag | Commit | Files |
|---|---|---|---|
| riddler-ex | `v0.10.0` | `e3a656a` | `priv/schemas/presented-answer.schema.json`, `priv/schemas/submit.schema.json`, `priv/schemas/finding.schema.json` |
| riddler_graphql | `v0.2.0` | `4b327a4` | `priv/riddler_graphql.graphql` |

The element types are generated from the presented-answer schema at
`v0.10.0`, and the core's envelope is checked against the schema definition
at `v0.2.0`. Every request names `riddler.screens/2` in `supports`, so the
server must carry riddler_graphql 0.2.0 or later.

**What was run.** Every change runs the full quality gate: the vendored
files' hashes, the generated types against the schema, the typecheck, the
lint, the engine-neutrality check, the suite with its coverage threshold,
the build and this documentation. In the suite, the React DOM components are
rendered with the React testing library on jsdom, and the React Native
components in the same runner with `react-native` aliased to
react-native-web, which draws them into jsdom; both are driven over recorded
Journey answers. The headless core was also run under the Hermes
command-line VM, as [Engines](#engines) describes.

**What was not run.** No device or simulator run has been made: the React
Native components have not run on React Native's own renderer, on Hermes in
an application, or on iOS or Android. The Hermes run covers the core, not
the two bindings.

## Engines

The headless core assumes no host environment: nothing in it imports a
server runtime's own modules, the DOM, React or React Native, and nothing
that ships evaluates text as code. The full gate's neutrality stage
(`scripts/engine-neutrality.mjs`) checks the source for each of those, and
for a call that depends on locale data or a regular-expression feature the
Hermes command-line VM refuses.

That check reads text, so the core is also run.
`scripts/hermes-conformance.mjs` bundles the core with the built-in
transport over a fake `fetch` that answers from the Journey fixtures (a few
of them edited on a copy, for a move the recorded server does not answer),
drives the Journey machine through every status it has and the moves between
them (a start, a read, a submit answered with findings or with waiting,
Back, the refusal, an invalid scope, an answer that fails the guards, a
waiting answer polled to done and to a screen, a blocked screen and Back
from it, a screen or a waiting answer kept after a failure in transit, a
draft re-presented and a draft refused), and runs it under the Hermes
command-line VM and under Node, comparing the two event by event. The run
of 2026-12-11 on Hermes release 0.12.0 (bytecode version 89) found zero
differences in every scenario; its
record is [`conformance/engine-proof.json`](conformance/engine-proof.json)
and its output [`conformance/engine-proof.txt`](conformance/engine-proof.txt).

That VM is an older release than the engine current React Native ships, and
it refuses the `class` keyword and an `async` function, so its bundle is
lowered first. The run is evidence about the engine family and about this
package's use of the language, not a run on the engine build an application
ships. It is a step run by hand, not a gate stage: it needs a directory
holding the Hermes VM and the bundling tools, passed with `--tools`.

## Development

```bash
mise install                        # the node and pnpm mise.toml pins
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm run gate          # the full quality gate
```

## License

MIT - see [LICENSE](LICENSE).
