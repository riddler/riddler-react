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

## Development

```bash
mise install                        # the node and pnpm mise.toml pins
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm run gate          # the full quality gate
```

## License

MIT - see [LICENSE](LICENSE).
