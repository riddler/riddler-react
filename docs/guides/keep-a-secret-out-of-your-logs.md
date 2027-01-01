# Keep a secret out of your logs and your crash reporter

A `secret_question` asks for something a visitor types and nobody should
read back, such as a library card's PIN. This guide says what the package
does with that value, and what is left to your app, so you can close the
rest.

## What the package does

Each of these holds in the core or the hook, so a component you register in
place of a default cannot undo it.

- **It never fills the input from the server.** A presented
  `secret_question` carries `held` and never a `value`. An answer that
  carries one, at any depth of a `group` or a `row`, fails the guards and
  puts the Journey in `failed`, so it is never drawn (`carriesSecretValue` in
  `src/core/guards.ts`).
- **It keeps the value out of the Journey's state.** What the visitor types
  is held by that question's own hook, outside the Journey's state, and
  leaves the device only in the `responses` of a submit. `setResponse`, and
  an element's `setValue`, with a secret question's key hands the value to
  that hook and keeps nothing (`createResponseStore` in
  `src/hooks/responses.ts`).
- **It clears the value.** After a submit the transport was called for, taken,
  refused or failed in transit, the value of every secret question on the
  screen submitted is cleared (`useJourney`'s `submit`, built by
  `createUseJourney` in `src/hooks/use-journey.ts`), and so is one whose
  question an answer no longer holds (`createResponseStore`). Until a clear
  comes, a submit can still send the value: one your own code makes just as a
  submit settles, for example. The Note of 2026-12-31 on the question hook,
  in [ADR-0001](../adr/0001-what-the-package-is.md), lists the limits.
- **It never puts the value in a draft.** With `drafts: true`, every secret
  question on the drawn screen, at any depth, is left out of a draft before
  the request is built (`withoutSecrets` in `src/core/journey.ts`).
- **It keeps no error it did not build.** An error the Journey keeps after a
  transport rejects is rebuilt from the rejection's `kind` and message alone,
  so a `cause` or the request an adapter attached is never kept (`rejected`
  in `createJourneyMachine`, `src/core/journey.ts`). The built-in
  transport's messages name at most an HTTP status and an error code, never
  a request's variables, responses, headers or body (`graphqlTransport` in
  `src/core/graphql-transport.ts`).
- **It logs nothing.**

The default inputs ask the platform not to keep the value either: on the
DOM a `password` input with `autocomplete="off"`, and on React Native a
`TextInput` with `secureTextEntry`, `autoCorrect` off, `autoCapitalize`
`"none"` and `autoComplete` `"off"`.

## What is yours

The value still passes through code the package does not own. Check each
of these in your app:

1. **A component you register for `secret_question`, or one of your own that
   calls `useQuestion` for it.** It is handed the value and a `setValue`. Do
   not log them, put them in your app's state, or send them anywhere.
2. **Your transport.** A submit's request carries the value in its
   `responses`. If you wrote an adapter (see
   [Supply your own transport](supply-your-own-transport.md)), do not log
   its variables or attach them to an error.
3. **Your GraphQL client and its tooling.** Anything that records an
   operation's variables records the submit that carries the value.
4. **Your crash reporter.** A reporter that records network requests, their
   bodies or breadcrumbs of them records the same submit. Scrub the
   `responses` of a `submitJourney` request in the reporter's own hook
   before an event is sent.

Your crash reporter, its settings and what it sends are your app's; the
package has no hook into it and sends it nothing.
