# @riddler/react

The React presentation layer for Riddler elements.

One package, three entry points:

| Import | What it is |
|---|---|
| `@riddler/react` | the React DOM binding |
| `@riddler/react/native` | the React Native binding |
| `@riddler/react/core` | the headless core both bindings share |

**This is the start of the package, not a usable library.** No code is published:
the registry holds only 0.0.0 placeholders that contain no code, and no entry
point here exports anything yet. What exists is the
scaffold: the build, the quality gate and the three empty entry points.

## Install

No code is published: every version on the registry is a 0.0.0 placeholder, and
the latest is 0.0.0. When the first real version is published, the install will be:

```bash
pnpm add @riddler/react@^0.1.0
```

The package has no runtime dependency: `react` and `react-native` are optional
peers, so a host takes on only the one it renders with.

The peer ranges are `react` 18.2 or 19 and `react-native` 0.79 or later. The
React Native floor is 0.79 because Metro, React Native's bundler, reads a
package's `exports` by default from that version, and `@riddler/react/native`
is reached through them.

## Laying out a row

The DOM components are unstyled and the package ships no stylesheet. A `row`
is a `div` with `data-riddler-element="row"`, carrying `data-riddler-align`
and `data-riddler-justify` where the row has them, and each element in it
carries `data-riddler-weight` where it has one. Until a stylesheet reads them,
a row's elements stand one after another. These few lines set them side by
side:

```css
[data-riddler-element="row"] { display: flex; gap: 1rem; }
[data-riddler-element="row"] > * { flex: 1 1 0; }
[data-riddler-element="row"] > [data-riddler-weight="2"] { flex-grow: 2; }
[data-riddler-element="row"] > [data-riddler-weight="3"] { flex-grow: 3; }
[data-riddler-align="center"] { align-items: center; }
[data-riddler-align="end"] { align-items: flex-end; }
[data-riddler-justify="space_between"] { justify-content: space-between; }
```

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
