# ADR-0001: @riddler/react draws what riddler presents, in React DOM and React Native over one headless core, and runs no engine on the device

Status: proposed

That this package is `@riddler/react`, one package whose root is React DOM,
whose `./native` is React Native and whose `./core` is headless, in the
repository riddler-react, was ruled by the operator, 2026-11-30. So were:
that rendering is server-only, the client drawing what the server answers and
posting submits, with no engine, condition evaluation or riddler core on the
device; the `JourneyTransport` interface in the core with one built-in
transport on plain `fetch` and no runtime dependency, an Apollo or urql host
writing a small adapter; a `useJourney` hook and unstyled default components
per element type for the DOM and for React Native, any of which a host may
replace through the registry, with the fallback, Back and secret rules living
in the core and the hooks so that a replacement cannot drop them; a host's own
element types registered by hand, typed by TypeScript module augmentation,
with the fallback for anything unregistered; hand-written guards for the
envelope and each element's type, trusting the server for the rest; the draft,
off unless the host turns it on, never carrying a drawn secret question's
response, and turned off for a Journey that answers `DRAFT_NOT_SUPPORTED`;
that Back stays available when `moves.back` is true and only a submit is
blocked; and that the client sends a datetime as the instant with the
device's own offset for that wall time, a host passing a `timeZone` to
override it.

That every request names the sets of element types the client draws, and
that the hook, the `Journey` component and `JourneyTransport` keep their
names, were decided by the conductor under a standing consent, 2026-11-30.
The rest - the signatures below, the polling numbers, how a wall time the
clocks skip or pass twice is read, and the worked examples - is this record's
own, written 2026-12-11 at `proposed`. No code of this package is cited here,
because none exists yet: the entry points on `main` hold nothing
(`src/core/index.ts`, `src/react/index.ts` and `src/native/index.ts` at
`aeab692`), and the code this record describes lands after it.

Every cite of riddler is of the riddler-ex repository at the tag `v0.10.0`
(`e3a656a`), of riddler_graphql at the tag `v0.2.0` (`4b327a4`), and of
riddler_live_view at the tag `v0.3.0` (`b7c60c8`). Each sibling record is
cited by its repository, its path and the heading of the entry, with that
entry's own Status line as it reads at the tag.

## Context

riddler presents a step of a Journey as data: a screen, waiting or done
(`Riddler.Journey.present/3`). The shape is published as a JSON Schema,
`priv/schemas/presented-answer.schema.json`, beside `submit.schema.json` and
`finding.schema.json` (riddler's `docs/adr/0005-journey-presented-as-data.md`,
the Amendment headed "the presented answer, the submit and a finding as a
published wire contract", accepted). That entry also states the contract a
client is built to for an element whose type it does not know, and leaves how
the client tells the visitor to the client; the schema says it in one
sentence: "a client that does not know its type does not render that element
and does not let the visitor submit that screen from it" (the schema's
top-level `description`).

riddler_graphql carries the same answer over GraphQL: one query, `journey`,
and three mutations, `startJourney`, `submitJourney` and `goBack`, answering
a union of `JourneyScreen`, `JourneyWaiting` and `JourneyDone`
(riddler_graphql's `docs/adr/0001-what-the-package-is.md`, Decisions 3 and 6,
accepted). A screen's `elements` cross as one JSON scalar, `RiddlerJSON`, in
riddler's own spelling (its Decision 4), and the committed schema file,
`priv/riddler_graphql.graphql`, is the client contract a client generates
from at a released version's tag (its Decision 10). From `v0.2.0` each of the
four root fields takes an optional `supports: [String!]`, the names of the
sets of element types the client draws (the same record's Amendment headed
"the sets a client supports, on every root field", proposed).

riddler 0.10.0 adds two containers, `group` and `row`, so a presented
screen's `elements` are a tree (riddler's ADR-0005, the Amendment headed "a
presented screen's elements are a tree", proposed), and fits every answer to
the sets a client names (the Amendment headed "named type sets, the sets a
client supports, and the answer fitted to them", proposed).

riddler_live_view draws the presented answer for a Phoenix LiveView page
(riddler_live_view's `docs/adr/0001-what-the-package-is.md`, proposed at
`v0.3.0`). A React or React Native host has no renderer. It brings its own
design system, usually its own GraphQL client, and, on a device, a JavaScript
engine where this package's rule against `eval`, `new Function` and a schema
compiler (`CLAUDE.md` at `aeab692`, "The core is engine-neutral") leaves the
usual JSON Schema validators out.

## Decision

### 1. One package, three entry points, no runtime dependency

`@riddler/react` is riddler's renderer for React. It is one npm package with
three entry points (`package.json`'s `exports` at `aeab692`):

| Import path | What it holds |
|---|---|
| `@riddler/react` | the React DOM binding: the hook, the registry and one unstyled default component per element type |
| `@riddler/react/native` | the React Native binding: the same hook and registry, with React Native default components |
| `@riddler/react/core` | the headless core: the transport seam, the built-in transport, the Journey's state, the guards, the fallback, the secret and draft rules and polling, for a host with no React at all |

Each binding re-exports the core's public names. The published package has
no `dependencies`: `react` and `react-native` are optional peers, and nothing
else is required at run time. No GraphQL client library is a dependency at
any level. The core imports nothing from Node, the DOM, React or React
Native (`CLAUDE.md` at `aeab692`, "What this project is").

### 2. Server-only: what the server answers is what is drawn

The client draws the answer the server hands it and sends back a start, a
submit, a back or a draft. No statechart engine, no condition evaluation and
no port of riddler's core runs on the device, and the package depends on
neither `@riddler/statifier` nor `@riddler/predicator`. A presented element
carries no condition (the presented answer's schema, the description of
`definitions.element`), so there is nothing left on the device to evaluate.
What a visitor may submit is read from `moves` and never derived from the
elements (the same schema, the description of `definitions.moves`). Which
screen comes next is the server's: the client never moves itself.

### 3. The transport seam, and one built-in transport on fetch

The core reaches the server through `JourneyTransport`, an interface of five
operations: `start`, `read`, `submit`, `back`, and an optional `draft`. Each
is handed the sets the client names (Decision 5) and settles with the core's
envelope or rejects with a `JourneyError`. Nothing in the core knows GraphQL.

The package ships one transport, `graphqlTransport`, for riddler_graphql's
four root fields. It POSTs each operation as a JSON GraphQL request with a
`fetch` the host passes, or the global one, and with headers the host passes
as a value or as a function read for each request. It uses no GraphQL client
library. Its documents name the four fields and no root type, because a
host's roots carry the host's names. It always sends `responses`, and a
draft, as a JSON object keyed by element key, `{}` when empty: `responses`
is non-null in the schema file, and the scalar refuses a list at the top of
an argument (riddler_graphql's ADR-0001, its Note of 2026-11-29, "Decision
4, the scalar's input limit").

A host on Apollo, urql or any other client writes its own small adapter: an
object implementing `JourneyTransport` over its own client, so that the
host's cache, links and authentication are used. A guide shows one.

### 4. What is typed, from which vendored file at which tag

The typed surface comes from two vendored sources and from nothing else:

| Source | Vendored file | What it types |
|---|---|---|
| riddler-ex at `v0.10.0` | `priv/schemas/presented-answer.schema.json` | the element types, generated from the `if`/`then` arms of `definitions.element` |
| riddler-ex at `v0.10.0` | `priv/schemas/submit.schema.json` and `priv/schemas/finding.schema.json` | read beside the first, as riddler publishes them together |
| riddler_graphql at `v0.2.0` | `priv/riddler_graphql.graphql` | the operations' documents and the core's envelope, checked against it |

The element types are generated by a script in this repository and
committed, so a host's build runs no generator, and the gate fails when they
drift from the vendored schema. At `v0.10.0` the schema enumerates twelve
types: `heading`, `text`, `image`, `divider`, `link`, `text_question`,
`choice_question`, `boolean_question`, `secret_question`, `button`, `group`
and `row` (the description of `definitions.element`). They form one union
discriminated on `type`, with a last member for an element of any other
type. Element fields keep riddler's spelling (`answer_options`,
`accessible_label`), because elements cross unchanged inside `RiddlerJSON`.

The envelope - the answer, the payload, a finding, waiting and done - is
the core's own, written by hand in GraphQL's spelling (`retryAfterMs`,
`elementKey`, `authorMessage`) and checked field by field and null by null
against the vendored schema file by a test. A gap between a vendored file
and what a server answers is a defect reported to the owning repository,
never a field this package invents.

Each vendored file is recorded with its repository, tag, commit and SHA-256,
and is refreshed only by a script that takes a tag. **A re-vendor is how a
new element type arrives**: riddler adds the type in a release, this package
vendors that release's tag, regenerates the union, adds a default component
to each binding, and ships them in a release of its own. Until then the type
is one the client does not draw, and Decision 7 applies to it.

### 5. The sets the client names on every request

Every request the client sends names, in riddler_graphql's `supports`
argument, the sets of element types its registry draws:
`riddler.screens/2`, the package's own, and then the name of each set the
host registers its own types under (Decision 9). No request is sent without
it.

`riddler.screens/2` alone covers what `riddler.screens/1` covers: riddler's
sets are `riddler.screens/1`, the eleven types riddler 0.9.0 presented, and
`riddler.screens/2`, "those eleven and `group` and `row`", and the types a
client supports are those of every set it names (`Riddler.Journey.present/3`,
its documentation, "The sets a client supports"). So naming
`riddler.screens/1` beside it would add no type, and no screen that a client
naming `riddler.screens/1` is handed is refused to this one. riddler_live_view
names both of riddler's sets (its ADR-0001, the Amendment headed "the
Journey names the sets it draws on every present, and a host's kind reaches
it through the host's set", proposed); this client names the second alone,
with the same effect.

A screen holding an element of a type no named set holds is answered as a
`JourneyWaiting` whose `reason` is `unsupported_elements` and whose
`retryAfterMs` is null (riddler_graphql's ADR-0001, the Amendment of
2026-12-02, "The refusal crosses as the `JourneyWaiting` it is"). The client
does not poll it, since asking again with the same sets answers the same
(`Riddler.Journey.present/3`, the third of its three answers), and shows it
with the notice of Decision 7. It carries no `moves`, so it offers no Back.

A screen answer to a client that names a set carries a nullable `hash`
(`JourneyScreen` in the schema file). The envelope carries it and the client
decides nothing on it.

### 6. `group` and `row`: the presented elements are a tree

A `group` carries `elements` of its own, an optional `title` and an
optional `style`; a `row` carries `elements`, and optional `align` and
`justify` (the `group` and `row` arms of `definitions.element`). A child of
a row may carry a `weight`; the schema declares `weight` on the base element
definition, "carried only on a row's child and only where the document wrote
one", and says a renderer may ignore it. The children of a screen, of a
`group` and of a `row` are all `elements`, and each is drawn in the order
the answer gives it.

Every walk the client makes is a walk of the tree, to any depth: the
fallback (Decision 7), the responses read for a submit, a button's outcome,
a finding placed by its `elementKey`, and the secret questions a draft
leaves out (Decisions 11 and 12). A question inside a group or a row is the
screen's as much as one on the screen's own list.

The DOM components are unstyled, and no stylesheet ships. Each draws plain
semantic HTML with `data-riddler-*` attributes in riddler_live_view's
spelling at `v0.3.0` (`data-riddler-element`, `data-riddler-key`,
`data-riddler-style`, `data-riddler-align`, `data-riddler-justify` and
`data-riddler-weight`; its ADR-0001, the Amendment headed "a group and a row
are drawn where riddler presents them, with their elements inside",
proposed), which a host's stylesheet selects on. React Native has no
stylesheet to leave a row's layout to, so the React Native `row` lays its
children out side by side itself, with `align`, `justify` and a child's
`weight` as flex; nothing else there is styled.

### 7. The fallback for a type the client does not draw, and Back

An element whose `type` the registry does not draw, at any depth of a
`group` or a `row`, is not drawn and not guessed at, and the screen it is on
is blocked: the core refuses a submit of a blocked screen before the
transport is called. The bindings draw a notice and every button disabled.
The notice's default sentence is riddler_live_view's, "Part of this screen
cannot be shown here, so it cannot be sent." (`@unknown_fallback` in
`RiddlerLiveView.Components`), and a host may replace it.

Back stays available on a blocked screen when `moves.back` is true; only a
submit is blocked. Going back answers nothing the visitor has not seen, and
a visitor on a screen the client cannot draw is otherwise stranded. When
`moves.back` is false, Back is not offered, blocked or not.

### 8. The component registry, and the rules a replacement cannot drop

The registry maps an element type to the component that draws it. The
package's defaults are merged with the host's `components`, and a host may
replace any default, a type the package draws included, `group`, `row` and
`button` among them. A React host brings its own design system, and the
registry is where it plugs in.

This departs from riddler_live_view, whose component map may not name a type
the package draws: a map that does raises `ArgumentError` (its ADR-0001, the
Note of 2026-11-27, "The component map may not name a kind the package
draws", and the Amendment headed "a group and a row are drawn where riddler
presents them, with their elements inside", "The component map may not name
`group` or `row`").

Three rules live in the core and the hooks, not in any component, so a
replacement cannot drop them:

| Rule | Where it holds |
|---|---|
| The fallback (Decision 7) | the core derives the types drawn from the registry's keys, marks the screen blocked, and refuses its submit before the transport, whatever a button component does |
| Back (Decision 7) | the core's `back` is offered from `moves.back` and is never blocked by the fallback |
| The secret rule (Decision 11) | the core's snapshot, its errors and its draft requests never carry a secret question's response, and the hook clears the typed value after a submit |

A replacement is handed the element and its handles (`ElementProps`
under "TypeScript signatures"): for a question, its `value` and a
`setValue` that records what the visitor enters; for a button, a `press`
that submits its outcome; for a `group` or a `row`, its `children`, the
elements inside it already drawn through the registry. It is handed nothing
through which it could submit a blocked screen or put a secret into a
draft: `press` goes through the core's submit, which refuses a blocked
screen before the transport, and `setValue` on a secret question reaches
only that question's own hook (Decision 11). Back is not an element: the
`Journey` component draws it from `moves.back`, and a host that lays out a
screen of its own calls the hook's `back`. What a host's own component does
with a value it is handed - logging it, say - is the host's.

### 9. A host's own element types

A host whose documents carry its own element types draws them by
registering a component for each by hand, under the type's name, and by
naming the set that holds them in `sets`, which the client sends in
`supports` (Decision 5). It types them by TypeScript module augmentation:
it adds each type's shape to the core's `HostElements` interface, and the
element union then carries it. An element of any type not registered, a
host's or a later riddler's, takes the fallback. The support is proven with
a fixture of a host type.

The server half is the host's and riddler's: a host passes riddler the set
holding its kinds, and exports `Riddler.Journey.Host`'s optional
`present/2`, so its answers are fitted with its own sets (riddler_graphql's
ADR-0001, the Amendment of 2026-12-02, "A host module that does not export
it has the answers fitted for it").

### 10. Hand-written guards; the server trusted for the rest

The core checks an answer with hand-written guards: the envelope (that the
answer is one of the three, with the fields each requires, and that a
payload carries a `journey`, an `answer` and a `findings` list) and each
element's `type`, which must be a string, at any depth. It trusts the server
for the rest: the fields of an element of a known type are not checked at
run time. No JSON Schema validator, no schema compiler, no `eval` and no
`new Function` ships. An answer that fails a guard puts the Journey in the
`failed` state; it never throws into the host.

### 11. The secret rule

A presented `secret_question` carries `held` and never a `value` (its arm of
`definitions.element`), and the client never fills its input from the
server. What a visitor types into it is held by that question's hook outside
the core's snapshot, and leaves the device only in the `responses` of a
submit. It is never in a snapshot, a state, an error, a thrown value, a log
line or a draft request, and the hook clears it after a submit, refused or
taken. The package logs nothing. `setResponse`, and an element's
`setValue`, which is `setResponse` for that element's key, hands a secret
question's value to that question's hook and never stores it in the core's
snapshot; every other question's value goes to the core's responses.

A draft is the place a secret could most easily leak, so it has a rule of
its own: every secret question on the drawn screen, at any depth, is left
out of a draft before the request is built. The client does not rely on
riddler_graphql, which drops such a response on the server too
(riddler_graphql's ADR-0001, Decision 7).

### 12. The draft

The draft re-presents the drawn screen against what the visitor has typed
but not sent, so that an element whose condition reads a response on the
same screen appears before a submit, as a LiveView page shows it
(riddler_live_view's ADR-0001, the Amendment headed "the Journey re-presents
a screen for the visitor's unsent typing, through a function the host
supplies", proposed). It is a read of `journey` with its `draft` argument
(riddler_graphql's ADR-0001, Decision 7):

- It is off unless the host turns it on, with `drafts: true`.
- It never carries a drawn secret question's response (Decision 11).
- It steps nothing. Its answer replaces the drawn screen, and what the
  visitor has typed is kept.
- One draft is in flight at a time, and the latest wins.
- A Journey that answers `DRAFT_NOT_SUPPORTED` has drafts turned off for
  the rest of it, and the visitor is not shown that error.

### 13. One refusal

riddler_graphql answers one error, byte for byte, for a Journey that does not
exist and for one the asker may not see (riddler_graphql's ADR-0001,
Decision 8, "One refusal"; `@refusal` in `RiddlerGraphQL.Resolvers`). The
client treats them as one: the Journey is `refused`, and no code path tells a
missing Journey from a forbidden one, retries either, or words them
differently. The access check runs on every ask, a poll included, so a
refusal mid-Journey ends what the client may show.

### 14. Waiting: polling on the retry hint

There is no subscription; a waiting Journey is polled (riddler_graphql's
ADR-0001, Decision 9). On a `JourneyWaiting`, the core asks `read` again
after `retryAfterMs`, clamped to a floor of 1000 ms and a cap of 30000 ms,
and after 3000 ms where the hint is null; the host may change each of the
three. One poll is in flight at a time. Polling stops on a screen, on done,
on a refusal and when nothing subscribes to the Journey any longer, and it
pauses while the page is hidden or the app is in the background, asking once
on return. A waiting answer whose `reason` is `unsupported_elements` is not
polled (Decision 5).

### 15. A datetime's zone

riddler's `datetime` format is an instant: a date and a time joined by `T`,
then `Z` or an offset, with no fraction of a second (riddler's
`docs/adr/0002-element-document.md`, the Amendment headed "`image`, `divider`
and `link`, the URL rule, the date and time formats, the hints and an
accessible label", "The date and time formats", accepted). A visitor picks a
wall time.

The client sends the wall time picked with the offset the device's own zone
has at that wall time, written `+HH:MM` or `-HH:MM`, or `Z` where the
offset is zero. A host may pass `timeZone`, a zone name such as
`"America/Denver"`, and the offset is then that zone's. A presented `min`,
`max` and value are shown as the wall times they are in the same zone. A
wall time the zone skips when its clocks go forward is read with the offset
in force before the change, and one it passes twice when they go back with
the offset in force first, as riddler_live_view reads them (its ADR-0001,
the Amendment headed "a datetime question is drawn in the visitor's time
zone, which the host supplies", accepted). Neither is refused. riddler
validates the instant.

This departs from riddler_live_view in one respect: with no zone given, that
renderer draws a datetime question as plain text the visitor types whole
(the same Amendment, "With no zone"), where this client uses the device's
zone, which a device always has.

## Consequences

- A React host renders a Journey with one hook or one component, a
  transport and, if it likes, its own components; a React Native host the
  same from `@riddler/react/native`. A host with no React drives the core
  alone.
- A host on Apollo or urql keeps its client: the adapter is the host's few
  lines, and the package carries no client's cache model.
- The package draws only what the server answers. A Path that needs
  something decided on the device is a different package, not an option of
  this one.
- A new riddler element type is drawn only after a re-vendor and a release
  of this package; until then the fallback hides it, blocks the submit and
  leaves Back available.
- A host that replaces a default owns that component's look, its
  accessibility and what it does with a value it is handed; it cannot drop
  the fallback, Back or the secret rule.
- Because the client always names `riddler.screens/2`, a server it talks to
  must carry riddler_graphql 0.2.0 or later, which takes `supports`; a
  GraphQL server whose schema does not define the argument refuses the
  request.
- The guards catch a malformed envelope and an element with no string
  `type`, and nothing finer: an element of a known type with a malformed
  field is drawn as the server sent it.

## TypeScript signatures

These are decisions about the public surface, stated as the package will
declare them; no source file is written by this record. `RiddlerElement` is
the union Decision 4 generates, and its members are not restated here.

```ts
// @riddler/react/core

/** A host's own element types, added by module augmentation (Decision 9). */
export interface HostElements {}

/** An element of riddler's twelve types, of a host's own, or of any other type. */
export type JourneyElement =
  | RiddlerElement
  | HostElements[keyof HostElements]
  | { type: string; key?: string; [field: string]: unknown };

export type Responses = Record<string, unknown>;

export interface JourneyScopeInput {
  kind: string;
  id: string;
}

export interface JourneyFinding {
  code: string;
  message: string;
  field: string | null;
  elementKey: string | null;
  position: { line: number; column: number } | null;
  authorMessage: string | null;
}

export type JourneyAnswer =
  | {
      __typename: "JourneyScreen";
      screen: { key: string; title: string | null };
      elements: JourneyElement[];
      moves: { outcomes: string[]; back: boolean };
      progress: { step: number; of: number } | null;
      hash: string | null;
    }
  | { __typename: "JourneyWaiting"; reason: string | null; retryAfterMs: number | null }
  | { __typename: "JourneyDone"; result: unknown };

export interface JourneyPayload {
  journey: string;
  answer: JourneyAnswer | null;
  findings: JourneyFinding[];
}

/** The seam between the core and a server (Decision 3). */
export interface JourneyTransport {
  start(request: {
    path: string;
    scope: JourneyScopeInput;
    supports: readonly string[];
  }): Promise<JourneyPayload>;
  read(request: { journey: string; supports: readonly string[] }): Promise<JourneyAnswer>;
  submit(request: {
    journey: string;
    screen: string;
    outcome: string;
    responses: Responses;
    supports: readonly string[];
  }): Promise<JourneyPayload>;
  back(request: {
    journey: string;
    screen: string;
    supports: readonly string[];
  }): Promise<JourneyPayload>;
  draft?(request: {
    journey: string;
    draft: Responses;
    supports: readonly string[];
  }): Promise<JourneyAnswer>;
}

/**
 * What a transport rejects with. `"refused"` is the one refusal
 * (Decision 13) and `"draft_not_supported"` a Journey that takes no draft
 * (Decision 12); the other kinds are the built-in transport's, recorded
 * with its code.
 */
export declare class JourneyError extends Error {
  readonly kind: "refused" | "draft_not_supported" | (string & {});
}

/** The one transport the package ships (Decision 3). */
export declare function graphqlTransport(options: {
  url: string;
  fetch?: typeof globalThis.fetch;
  headers?: Record<string, string> | (() => Record<string, string>);
}): JourneyTransport;


export type JourneyStatus =
  | "idle"
  | "loading"
  | "screen"
  | "waiting"
  | "done"
  | "refused"
  | "failed";
```

```ts
// @riddler/react, and @riddler/react/native with React Native components

import type { ComponentType, ReactElement, ReactNode } from "react";

export interface ElementProps<E extends JourneyElement = JourneyElement> {
  element: E;
  /** True on a blocked screen (Decision 7). */
  blocked: boolean;
  /** The findings whose `elementKey` is this element's key. */
  findings: JourneyFinding[];
  /**
   * A question's value: the response held for its key, or, for a
   * `secret_question`, what the visitor has typed, held by that question's
   * hook alone (Decision 11). Undefined for an element that is not a question.
   */
  value: unknown;
  /** `setResponse` for this element's key; a no-op for an element that is not a question. */
  setValue(value: unknown): void;
  /**
   * For a `button`, `submit` with its outcome, through the core, which
   * refuses a blocked screen before the transport; a no-op otherwise.
   */
  press(): void;
  /** For a `group` or a `row`, its elements drawn through the registry; null otherwise. */
  children: ReactNode;
}

/** An element type to the component that draws it (Decision 8). */
export type ComponentMap = { [type: string]: ComponentType<ElementProps<any>> };

export interface UseJourneyOptions {
  transport: JourneyTransport;
  /** The Journey to resume, or the Path and scope to start one under. */
  journey?: string;
  start?: { path: string; scope: JourneyScopeInput };
  /** Merged over the package's defaults; any default may be replaced. */
  components?: ComponentMap;
  /** The host's own set names, sent after `riddler.screens/2`. */
  sets?: readonly string[];
  /** Off unless true (Decision 12). */
  drafts?: boolean;
  /** A zone name; the device's own zone where absent (Decision 15). */
  timeZone?: string;
}

export interface JourneyHandle {
  status: JourneyStatus;
  answer: JourneyAnswer | null;
  findings: JourneyFinding[];
  /** True when the drawn screen holds an element the registry does not draw. */
  blocked: boolean;
  submit(outcome: string): void;
  back(): void;
  setResponse(key: string, value: unknown): void;
}

export declare function useJourney(options: UseJourneyOptions): JourneyHandle;

export declare function Journey(props: UseJourneyOptions): ReactElement;
```

## Worked examples

**Patron registration, a group, a row and a secret, in a React app.** The
library's web app renders the Journey with the built-in transport:

```tsx
import { Journey, graphqlTransport } from "@riddler/react";

const transport = graphqlTransport({ url: "/api/graphql" });

<Journey transport={transport} start={{ path: "patron_registration", scope: { kind: "branch", id: "central" } }} />;
```

The client sends `startJourney(path: "patron_registration", scope: {kind:
"branch", id: "central"}, supports: ["riddler.screens/2"])`. The first
screen, `patron_name`, holds the group `name_card`, titled "Name on your
card" with the style `card`, holding the row `name_row`, which holds
`given_name` with weight 1 and `family_name` with weight 2; then the button
`name_next`. The DOM binding draws a `fieldset` with
`data-riddler-style="card"` opening on its title, inside it a `div` with
`data-riddler-element="row"`, inside that the two questions with
`data-riddler-weight="1"` and `data-riddler-weight="2"`. The patron fills
both names and presses Continue; the submit carries both responses under
their keys, as if the questions sat on the screen's own list.

The next screen asks for a `library_pin`, a `secret_question` presented with
`"held": false` and no value. The patron types it and presses Continue. The
PIN leaves the device in that submit's `responses` and nowhere else, and the
input is empty afterwards. Had the host turned `drafts` on, a draft sent
while the patron typed would have carried no `library_pin`.

The card is then printing: the answer is `JourneyWaiting` with `reason`
`card_printing` and `retryAfterMs` 5000, and the client asks `journey` again
after 5 seconds, until a screen or done.

A patron who opens the link of another patron's Journey, and one who opens a
link to a Journey that was never started, are both shown the same refused
state.

**The branch-library onboarding, a host type and a replaced default, in a
React Native app.** The library's staff app draws the branch map, a type of
its own in the set `library.onboarding/1`, and uses its own button:

```tsx
import { Journey } from "@riddler/react/native";
import { BranchMap, StaffButton } from "./onboarding";

declare module "@riddler/react/core" {
  interface HostElements {
    branch_map: { type: "branch_map"; key: string; label: string };
  }
}

<Journey
  transport={transport}
  journey={journeyId}
  sets={["library.onboarding/1"]}
  components={{ branch_map: BranchMap, button: StaffButton }}
/>;
```

Every request names `supports: ["riddler.screens/2", "library.onboarding/1"]`.
The `StaffButton` replaces the package's `button`: it draws the element's
`label` in the library's own style and calls `press` when tapped. On a
blocked screen it is handed `blocked: true` and draws itself disabled, and
were it to call `press` anyway, the core's submit would refuse the screen
before the transport. The orientation screen asks for a `datetime`, the first session's
start. A staff member in Denver picks 09:30 on 14 December 2026, and the
client sends `2026-12-14T09:30-07:00`. A host that passes
`timeZone="America/New_York"` for a branch in that zone has the same pick
sent as `2026-12-14T09:30-05:00`.

A build of the app that names `library.onboarding/1` but registers no
component for `branch_map` is handed the screen with the map; the client draws
the rest, shows "Part of this screen cannot be shown here, so it cannot be
sent.", draws Continue disabled and keeps Back, since `moves.back` is true.
A build that names no `library.onboarding/1` is answered the
`unsupported_elements` waiting answer, shows the same notice, and does not
poll.

## What this does not decide

- The built-in transport's mapping of every error code and of a network
  failure to a `JourneyError` kind beyond the two named above.
- The names of the options that change the polling numbers, the notice's
  sentence and an element's class.
- What a visitor is shown for a refusal, a failure or progress beyond the
  notice of Decision 7.
- A device or simulator run, and the earliest React and React Native
  versions the package supports.
- A subscription, an anonymous visitor, and an engine on the device.

## Note, 2026-12-11: how the core holds the secret rule against a server and an adapter

Two readings of Decision 11 in the core, taken 2026-12-11. Neither changes
what a host passes or calls.

- **A secret question presented with a value fails the guards.** Decision 10
  trusts the server for the fields of an element of a known type; the secret
  rule is the one exception. A `secret_question` carrying a `value`, at any
  depth of a `group` or a `row`, fails the guards, and the Journey is
  `failed` with a fixed message, as for any answer that fails them
  (`carriesSecretValue` in `src/core/guards.ts`). The answer is refused
  rather than drawn with the value removed: the presented answer's schema
  already refuses it (the `secret_question` arm of `definitions.element`,
  `"not": {"required": ["value"]}`), so a server that sends one is answering
  outside the schema, and a client that quietly repaired the answer would
  hide that.
- **The error the core keeps is one it builds.** A transport's rejection is
  never kept as the value it rejected with. A `JourneyError`, from this
  package or another copy of it, is rebuilt from its `kind` and its message
  alone, so a `cause` or any other field an adapter hung on it - the request
  it sent, a response among it - is never in a snapshot; anything else is
  replaced by a `transport` error with a fixed message, as before
  (`rejected` in `createJourneyMachine`, `src/core/journey.ts`). The message
  itself is the transport's, and `JourneyError`'s contract already says it
  never carries a request's responses; every message of the built-in
  transport is a sentence of its own, naming at most an HTTP status and an
  error code (`graphqlTransport`).

The draft's rule in Decision 11, that every secret question on the drawn
screen is left out of a draft before the request is built, belongs to the
draft itself (Decision 12), which the core does not send yet.

## Note, 2026-12-11: how the core sends a draft

Decision 12 is now sent by the core, behind the machine's `draft`
(`createJourneyMachine`, `src/core/journey.ts`), which the hooks have yet to
call. The readings it takes, 2026-12-11; none changes what a host passes or
calls, and `drafts` keeps the name and place the signatures give it.

- **Which secret questions are left out.** Every `secret_question` on the
  drawn screen, at any depth, is left out by its key: inside a `group` or a
  `row`, and inside any other element that holds elements, drawn or not
  (`withoutSecrets`). The draft is a copy built when it is asked for, and a
  draft held behind one in flight is narrowed again against the screen drawn
  when it is sent, since the answer before it may have drawn a secret
  question the screen did not hold.
- **One in flight, and the latest wins.** A draft asked for while one is in
  flight is held, a later one replacing it, and the one held is sent when
  the first settles; the step that takes the held draft is the one that
  ends the chain, so no draft asked for is lost and none is sent after a
  newer one (`createJourneyMachine`).
- **A draft is not a move.** It never sets `pending`, so a submit or a back
  is never held behind it, and a draft is ignored while a move is in flight.
  A move, a read, a start or a resume made while a draft is in flight wins:
  the draft's answer is dropped, and a draft held behind it is not sent.
- **What the answer replaces.** Only a screen of the same key replaces the
  drawn one; the status, the Journey, the error and the findings of the last
  move stay, the findings placed again on the elements now drawn, and
  `blocked` and `undrawn` are read from the new screen. The same key is how
  a binding tells a re-present from a step. Nothing the visitor typed is in
  the snapshot, before or after: the hooks hold it.
- **A draft that fails shows nothing.** An answer that is not a screen of
  the same key, an answer that fails the guards, a rejection of any kind and
  a transport that throws all leave the snapshot as it was; no draft
  failure fails the Journey or sets its error. Drafts stay on after such a
  failure. `DRAFT_NOT_SUPPORTED` alone turns them off, for each Journey id
  that answers it: a resume of any of them keeps them off, and a Journey
  under another id has the host's setting.

## Note, 2026-12-11: the DOM components, the Journey component's names and a host's zone

The React DOM binding now ships its default components and the `Journey`
component (`defaultComponents` in `src/react/components.ts`, `Journey` in
`src/react/journey.ts`). "What this does not decide" left open the names of
the options that change the notice's sentence and an element's class, and
what a visitor is shown for progress; the names and defaults below, and the
`zoneOffset` option, were ruled by the operator, 2026-12-11. The rest of this
Note is this record's own reading, taken the same day. The record stays
`proposed`.

**The `Journey` component's props.** `Journey` takes the hook's options and
five of its own, each optional, each a value the host may replace:

| Prop | What it changes | Where absent |
|---|---|---|
| `className` | classes added to the screen's own `riddler-screen`, on its root `section` | the screen's own class alone |
| `unknownText` | the notice on a blocked screen (Decision 7) | "Part of this screen cannot be shown here, so it cannot be sent." |
| `backLabel` | the Back control's text | "Back" |
| `progressLabel` | the accessible name of the progress bar | "Progress" |
| `heldText` | what a `secret_question` presented with `held` true shows | "A value is held." |

Each default is riddler_live_view's at `v0.3.0`: the `unknown_text`,
`label`, `progress_label` and `held_text` attributes of its `elements/1`,
`back/1`, `frame/1` and `secret_question/1` (`RiddlerLiveView.Components`).
Each default component carries a fixed class, `riddler-` and its type
(`riddler-heading`, `riddler-text-question`), as riddler_live_view's do;
there is no option for a class per type. A host that wants another class on
one type replaces or wraps that type's default.

**Progress** is a `progress` element whose `value` is the step and whose
`max` is the number of steps, holding the text `step / of` (`2 / 5`), with
`progressLabel` as its `aria-label`. It is drawn only where the answer
carries `progress`.

**Findings** show the finding's `authorMessage` where it has one, and its
`message` otherwise; the package has no sentence of its own for a finding
and no option for one. A finding is drawn beside the element its
`elementKey` names, at any depth of a `group` or a `row`, and the element's
`aria-describedby` names it. Every other finding, and one that names an
element the client does not draw, is drawn above the screen's elements with
`role="alert"`, and the screen's `section` names them (`Journey`).
Where a default draws no markup for an element it is handed (an image or a
link whose URL is not drawn, a heading with no text, a button whose outcome
the screen does not offer), that element's findings are drawn in its place
(`defaultComponents`).

**`defaultComponents`** is exported from `@riddler/react`: the twelve
defaults, keyed by type. Each is a function of its own element's
`ElementProps`, so a host reads one back out, `defaultComponents.text`, and
draws or wraps it with no cast and no `any` (`defaultComponents` in
`src/react/components.ts`, and `test/host-types/wrap-default.ts`, which compiles
only while that holds). `ComponentMap` is typed per type: each of riddler's
types, and each type a host adds to `HostElements` (Decision 9), takes an
optional component written for that type's own element, a function, a `memo`
or a class, and refuses one written for another type's (`ComponentMap` in
`src/hooks/types.ts`; `test/host-types/wrap-default.ts` registers a `memo` and
a class under `text` and is refused an image's under it). This replaces the
`ComponentMap` under "TypeScript signatures", a component of `ElementProps` of
`any` under any string: a host's own type is registered once the host has
added it to `HostElements`, as Decision 9 has it type its elements. The
registry drops an entry that holds no component, so a type left `undefined` in
a host's map takes the fallback rather than counting as drawn (`registry` in
`src/hooks/use-journey.ts`).

**A host's zone (Decision 15).** A host that overrides the device's zone
passes two options beside each other, `timeZone` and `zoneOffset`:

```ts
interface UseJourneyOptions {
  // ...the options in "TypeScript signatures"
  timeZone?: string;
  zoneOffset?: (wallTime: string, timeZone: string) => number;
  baseUrl?: string;
}
```

`zoneOffset` is handed a wall time, `YYYY-MM-DDTHH:MM` or
`YYYY-MM-DDTHH:MM:SS`, and the zone's name, and answers that zone's offset
at that wall time in whole minutes east of UTC (`-420` for
`"America/Denver"` in December). For a wall time the zone skips or passes
twice it answers the offset in force before the change, the reading Decision
15 states. Where either option is absent, the device's own offset is read
from `Date`. The package consults no locale data for it: the neutrality
stage refuses `Intl` in every folder under `src`, the binding folders
included, and stays as it is. So `timeZone` alone no longer changes the
zone, which amends the sentence of Decision 15 "A host may pass
`timeZone`, a zone name such as `"America/Denver"`, and the offset is then
that zone's": the offset is then the one `zoneOffset` answers. To show a
presented instant as a wall time, `zoneOffset` is asked at the instant's wall
time in UTC and then at the wall time that offset gives (`wallFor` in
`src/hooks/datetime.ts`); the wall time picked is sent with the offset at it,
`Z` where that is zero (`instantFor`).

**Image and link URLs.** An image's `src` is drawn when it opens on
`https://` or `data:`, or is host-relative; a link's `href` when it opens on
`https://` or is host-relative. Host-relative is a path opening on a single
`/`; it is resolved against the origin of `baseUrl`, its scheme and host,
and is not drawn where there is no `baseUrl` or where `baseUrl` is not an
`https:` URL, so a URL resolved against it is `https:` too. Anything else is
not drawn, and neither is a URL holding a space, a control character or a
backslash, which a browser would drop or read as a `/` (`imageSource` and
`linkTarget` in `src/hooks/urls.ts`).

**Where `baseUrl`, `timeZone` and `zoneOffset` take effect.** They are
options of the hook's `UseJourneyOptions`, so the `Journey` component takes
them with the rest, and they are read by the default components the `Journey`
component draws (`Journey` hands them down). The hook does not read them: a
host that calls `useJourney` and draws `defaultComponents` itself, outside a
`Journey`, has the device's zone and no `baseUrl`.

**What the `Journey` component draws in each state.** A screen is laid out as
the component's comment in `src/react/journey.ts` says. The waiting answer
the server gives for a screen the client does not draw is the notice alone,
in the screen's `section`. A waiting answer that is polled, done, a refusal
and a failure draw nothing; a host that shows one reads the status from
`useJourney`. On a blocked screen every button is drawn disabled and names
the notice, and Back stays enabled where `moves.back` is true.

## Note, 2026-12-11: the React Native components and the Journey component's names

The React Native binding now ships its default components and its `Journey`
component (`defaultComponents` in `src/native/components.ts`, `Journey` in
`src/native/journey.ts`). That its defaults are exported as
`defaultComponents`, the same name as the DOM binding's, was ruled by the
operator, 2026-12-11. The rest of this Note is this record's own reading,
taken the same day. The record stays `proposed`.

**`defaultComponents`** is exported from `@riddler/react/native`, keyed by
type: `heading`, `text`, `image`, `divider`, `link`, `button`, `group` and
`row`. The question types are not among them yet, so an element of one of
them is one this binding does not draw, and Decision 7 applies to its screen.
Each default is a function of its own element's `ElementProps`, so a host
reads one back out and wraps it with no cast, as the DOM binding's
(`test/host-types/wrap-native-default.ts`).

**Added 2026-12-11: the question types.** `defaultComponents` from
`@riddler/react/native` now also carries `text_question`, `choice_question`,
`boolean_question` and `secret_question`, so it is keyed by riddler's twelve
types, as the DOM binding's is. The sentence above that the question types
are not among them, and that Decision 7 applies to a screen holding one, held
until this addition and no longer does. This is this record's own reading,
taken the same day; the record stays `proposed`. Each question is drawn as
its label in a `Text`, its control, the findings that name it beside it, and
its `help` in a `Text`, in one `View` that takes the element's weight. React
Native ties no `Text` to an input, so a control's `accessibilityLabel` is the
question's `accessible_label`, else its `label`, and its `accessibilityHint`
the `accessible_description`. A question is never disabled: on a blocked
screen only a submit is, as on the DOM. Nothing is styled, by Decision 6.

| Type | Drawn with |
|---|---|
| `text_question` | a `TextInput`, `multiline` under the `multiline` style where the format is absent or `pattern` |
| `choice_question` | a `Pressable` per option with the role `radio` inside a `View` with the role `radiogroup`, or the role `checkbox` and no group role under `select: "many"`; each carries `accessibilityState.checked`, its label and the option's `description` |
| `boolean_question` | a `Switch` |
| `secret_question` | a `TextInput` with `secureTextEntry`, `autoCorrect` false, `autoCapitalize` `"none"` and `autoComplete` `"off"` |

A text question's keyboard comes from its format alone (`keyboardOf` in
`src/native/components.ts`):

| Format | `keyboardType` | `inputMode` |
|---|---|---|
| `email` | `email-address` | `email` |
| `phone` | `phone-pad` | `tel` |
| `integer`, `number` | `numbers-and-punctuation` on iOS, `numeric` elsewhere | not set |
| `pattern`, `date`, `time`, `datetime`, none | not set: the default keyboard | not set |

`inputMode` wins over `keyboardType` on a device, so the numeric formats set
`keyboardType` alone. On iOS every number pad has no minus sign, `numeric`
included (React Native draws it as the decimal pad), so there the numeric
formats take the keyboard of numbers and punctuation, read from `Platform`,
and a negative response stays typeable; elsewhere they take `numeric`.

React Native's core has no slider, no stepper and no date or time picker, and
the package takes no dependency for one. So the `slider` and `stepper` styles
draw the same `TextInput` with the format's keyboard; a `date`, a `time` and
a `datetime` are typed as text in riddler's format; and a native picker is
the host's replacement component (Decision 8). A datetime is shown as the
wall time it is in the zone and a wall time typed whole is sent as the
instant it is there, by the shared rule of Decision 15 and the Note of
2026-12-11 on the DOM components (`wallFor` and `instantFor` in
`src/hooks/datetime.ts`); text that is not yet a wall time is shown and sent
as typed. A `TextInput` has no `min`, `max`, `step` or `required`, so none of
them is drawn on React Native; riddler checks a response on the server, and
its findings come back by `elementKey`.

A choice question's `chips`, `dropdown` and `list` styles and its
`searchable` hint are drawn as the same plain list of options: Decision 6
styles nothing else on React Native, the core has no picker, and filtering
the options would need visitor-facing text no ruling gives. A host that wants
any of them replaces the default.

A secret question's `TextInput` is filled from that question's own hook
alone, never from the element the server presented, and is empty again after
a submit the transport was called for, taken or refused, because the hook
clears it (Decision 11). Where the question is presented with `held` true,
`heldText` is drawn after its findings (`defaultComponents`).

**The `Journey` component's props.** The React Native `Journey` takes the
hook's options and four of the DOM `Journey`'s props, with the same defaults:
`unknownText`, `backLabel`, `progressLabel` and `heldText`. It takes no
`className`. React Native has no class, and Decision 6 styles nothing on React
Native beyond a `row`'s layout and a row's element's weight, so there is no
class for the prop to add and no other style for a host to reach through it;
a host that wants its own look replaces or wraps the defaults.

## Note, 2026-12-11: what `HostElements` decides, and a type left `undefined`

Two sentences of the Note of 2026-12-11 on the DOM components are read more
exactly here. Neither changes what a host passes or calls, and the record
stays `proposed`. This is this record's own reading, taken the same day.

- "a host's own type is registered once the host has added it to
  `HostElements`": what `HostElements` decides is whether a `ComponentMap`
  literal naming the type compiles. A literal naming a type that neither
  riddler's union nor `HostElements` holds is refused at compile time; at
  run time the registry draws a component under any type a host passes,
  augmented or not (`registry` in `src/hooks/use-journey.ts`, read at
  `678fe25`; `test/host-types/guides/support-map-refusals.ts`).
- "a type left `undefined` in a host's map takes the fallback rather than
  counting as drawn": a `ComponentMap` literal that leaves a type
  `undefined` is refused at compile time under `exactOptionalPropertyTypes`,
  so that run-time guard is for a JavaScript host and for a host compiled
  without that flag (the same two anchors).

## Note, 2026-12-31: the core exports the Journey's state machine

`@riddler/react/core` now exports the state machine it holds, so that a host
with no React can run a Journey. That the names are the function and its four
types, `createJourneyMachine`, `JourneyMachine`, `JourneyMachineOptions`,
`JourneySnapshot` and `PollingOptions`, the smallest set a typed host needs,
was ruled by the operator, 2026-12-31. The rest of this Note is this record's
own reading, taken the same day. The record stays `proposed`.

As the package declares them, comments left out (`src/core/journey.ts`; the
entry is `src/core/index.ts`):

```ts
export declare function createJourneyMachine(options: JourneyMachineOptions): JourneyMachine;

export interface JourneyMachineOptions {
  transport: JourneyTransport;
  sets?: readonly string[];
  draws: Iterable<string>;
  polling?: PollingOptions;
  drafts?: boolean;
}

export interface PollingOptions {
  floorMs?: number;
  capMs?: number;
  nullHintMs?: number;
}

export interface JourneyMachine {
  getSnapshot(): JourneySnapshot;
  subscribe(listener: () => void): () => void;
  start(request: { path: string; scope: JourneyScopeInput }): Promise<void>;
  resume(journey: string): Promise<void>;
  read(): Promise<void>;
  submit(outcome: string, responses: Responses): Promise<void>;
  back(): Promise<void>;
  draft(responses: Responses): Promise<void>;
  pausePolling(): void;
  resumePolling(): void;
}

export interface JourneySnapshot {
  readonly status: JourneyStatus;
  readonly journey: string | null;
  readonly answer: JourneyAnswer | null;
  readonly findings: readonly JourneyFinding[];
  readonly elementFindings: ReadonlyMap<string, readonly JourneyFinding[]>;
  readonly screenFindings: readonly JourneyFinding[];
  readonly pending: boolean;
  readonly blocked: boolean;
  readonly undrawn: ReadonlySet<JourneyElement>;
  readonly error: JourneyError | null;
}
```

- **Both React entries carry the same names**, because each re-exports the
  core's public names (Decision 1). A test holds each of the three entries to
  its whole list of exports, types included (`test/entry-exports.test.ts`).
- **The scheduler is not public.** What times a poll is internal to the core
  (`PollScheduler` in `src/core/scheduler.ts`): no entry exports it, and
  `PollingOptions` is the three numbers of Decision 14 and nothing else.
- **Polling runs only while something subscribes.** A waiting Journey whose
  machine has no subscriber is not polled, as Decision 14 has it
  (`shouldPoll` in `createJourneyMachine`). A host with no React subscribes
  to be told of changes and to keep a waiting Journey polled.
- **Two claims hold with this change.** Decision 1's row for
  `@riddler/react/core`, which says the core serves "a host with no React at
  all", and the sentence of Consequences "A host with no React drives the
  core alone": a test starts, resumes, submits, goes back, polls and
  unsubscribes, importing nothing of the package but that entry
  (`test/core-host.test.ts`).

## Note, 2026-12-31: the React Native image and divider draw a size

On React Native an image drawn from a URL has no size until a style gives it
one, and a `View` holding nothing has no height, so the `image` and `divider`
defaults had no height unless a `row` stretched them, and a divider had no
colour even then. That both now draw a size, an image from riddler's hints
and a divider as a hairline, each still replaceable by the host, was ruled by
the operator, 2026-12-31. The sizes and the grey below, and the rest of this
Note, are this record's own reading, taken the same day. The record stays
`proposed`.

**An `image`** takes its style from its `size`, one of the six names riddler
offers (riddler's `docs/adr/0002-element-document.md` at `v0.10.0`, the
Amendment Decision 15 cites, "The hints") (`imageStyle` in
`src/native/components.ts`):

| `size` | Style |
|---|---|
| `icon` | `width` 24, `height` 24 |
| `avatar` | `width` 48, `height` 48 |
| `small` | `width` `"100%"`, `height` 120 |
| `medium` | `width` `"100%"`, `height` 200 |
| `large` | `width` `"100%"`, `height` 320 |
| `banner` | `width` `"100%"`, `aspectRatio` 3 |
| none, or any other name | as `medium` |

Its `fit` is the `resizeMode` where it is one of the two names riddler offers,
`contain` and `cover`. An absent `fit` is `contain`, and so is any other name,
which is not handed to React Native: `fit` is an open string, and a name
outside React Native's own is not a resize mode (`DefaultImage` in the same
file).

**A `divider`** is a `View` with `width` `"100%"`, `height`
`StyleSheet.hairlineWidth` and `backgroundColor` `#808080`, a grey midway
between black and white, so that it shows on a light and on a dark background
(`DefaultDivider` in the same file).

**In a `row`**, a document gives an image or a divider a `weight`, and gives
one to a `group` that holds either; an `icon` and an `avatar` need none. A
`weight` is still the element's `flex`, laid over the style above, so a
weighted image or divider takes its share of the row in place of the width
above, an `icon` and an `avatar` included, and keeps its height, or its shape
under `banner`. With findings beside it, the `View` that holds both takes the
`flex`, and the image or divider keeps the style above inside it
(`withFindings` in the same file). Without a `weight`, a full-width one:

- directly in the row and with no findings, takes the row's whole width, and
  with other elements beside it the row runs past its edge;
- with findings, or inside a `group` with no `weight`, is only as wide as the
  finding's text or the group's other elements, and has no width where the
  group holds nothing else; a `banner` takes the row's whole width there too.

**What changes for a host that drew a weighted image in a `row`.** Where the
row stretched its elements, as it does unless its `align` is `start`,
`center` or `end`, that image with no findings already drew, as high as the
elements beside it made the row. It now takes its `size`'s height, `medium`'s
where it names none, so the row may grow, and its resize mode is `contain`
unless its `fit` is `cover`, where none was set before (`withFindings`,
`DefaultImage` and `DefaultRow` in `src/native/components.ts`, read at
`b560d43`).

**What a host replaces** is what it replaced before: a component passed for
`image` or `divider` in `components` is drawn in place of the default, style
included (Decision 8). No export, option or prop is added.

**The sentences this amends.** Each is read with an `image`'s size and a
`divider`'s line added to what React Native styles; nothing else there gains
a style, and the DOM components stay unstyled.

- The opening's "unstyled default components per element type for the DOM and
  for React Native".
- Decision 6's "nothing else there is styled".
- In the Note of 2026-12-11 on the React Native components: "Decision 6
  styles nothing else on React Native", and "Decision 6 styles nothing on
  React Native beyond a `row`'s layout and a row's element's weight". That
  Note's "Nothing is styled, by Decision 6" is said of the questions, and
  still holds of them.

## Note, 2026-12-31: the option that changes the polling numbers

"What this does not decide" left open the names of the options that change
the polling numbers. That it is one option, `polling`, holding `floorMs`,
`capMs` and `nullHintMs`, each a number and each optional, with the core's
timer kept private, was ruled by the operator, 2026-12-31. How its numbers
are compared, and the rest of this Note, are this record's own reading, taken
the same day. The record stays `proposed`.

`UseJourneyOptions` gains one field (`src/hooks/types.ts`), so `useJourney`
and the `Journey` component take it in both bindings. Its type is the core's
`PollingOptions`, as the Note of 2026-12-31 on the state machine gives it:

```ts
export interface UseJourneyOptions {
  // every field above, and:
  polling?: PollingOptions;
}
```

| Number | What it is in Decision 14 | Default |
|---|---|---|
| `floorMs` | the floor `retryAfterMs` is clamped to | 1000 |
| `capMs` | the cap `retryAfterMs` is clamped to | 30000 |
| `nullHintMs` | the wait where the hint is null | 3000 |

- **An invalid number is its default.** One that is negative or not finite is
  replaced by the default in the table (`pollingNumbers` in
  `src/core/journey.ts`), as the core did before this option existed.
- **The numbers are compared by value, not the object that holds them.** An
  object written inline on every render restarts nothing, and neither does an
  invalid number in place of an absent one, since both are the default
  (`createUseJourney` in `src/hooks/use-journey.ts`).
- **A number that changes on a mounted Journey builds the state machine
  again**, as a change of the sets, of the types drawn or of the draft
  setting does. The Journey it held is read again, not started again, and
  what the visitor has typed and not sent is dropped (`createUseJourney` in
  the same file). A host keeps the numbers fixed while a Journey is mounted.

Decision 14's "the host may change each of the three" holds with this change
for a host of either binding; the core's own option already gave it to a host
with no React. Of the second item of "What this does not decide", the
options' names are decided here; the notice's sentence and an element's class
are not this Note's.

## Note, 2026-12-31: the question hook, for a screen a host lays out itself

A secret question's value lives only in a mounted question hook (Decision
11), and only the package's own element renderer mounted one, so a host that
laid a screen out itself could not submit a screen holding a
`secret_question`. That such a host calls that hook, exported as
`useQuestion(handle, element)` and answering the value and a setter, that the
host keeps its layout, and that the package holds the secret and clears it
after a submit, was ruled by the operator, 2026-12-31. Each later ruling is
cited below with its date. The rest of this Note is this record's own
reading, of 2026-12-31 and 2027-01-01. The record stays `proposed`.

Both `@riddler/react` and `@riddler/react/native` export it (`useQuestion` in
`src/hooks/question.ts`), as the package declares it:

```ts
export declare function useQuestion(
  handle: JourneyHandle,
  element: JourneyElement,
): { value: unknown; setValue(value: unknown): void };
```

It is the only public hook beside `useJourney`. `@riddler/react/core` does not
export it, so a host with no React is not served by it. The elements the
registry draws hold their values with the same hook (`ElementView` in
`src/hooks/elements.ts`).

- **What it answers.** `value` is what the visitor has entered, or else the
  value the server presented; for a `secret_question`, only what the visitor
  has typed. For an element that is not a question - a heading, a row, one
  with no key - `value` is undefined and `setValue` does nothing. A `handle`
  that is not the object `useJourney` answered, a copy of it included, throws
  a `TypeError` whose message is fixed and names no value (`useQuestion`).
- **When a secret is sent.** In a submit made while the hook is mounted for
  the question on the screen the Journey is on (`collect` in
  `createResponseStore`, `src/hooks/responses.ts`). A question that a React
  `Suspense` or `Activity` hides is still mounted.
- **When a secret is cleared.** At each of these, within the limits listed
  after them. Once it is cleared, no submit sends it:
  - after a submit the transport was called for, taken, refused or failed in
    transit, for the visit to the screen it was made from (`createUseJourney`
    in `src/hooks/use-journey.ts`). On React 18 the value can still be drawn
    for a time after that clear;
  - when the Journey takes an answer, a draft's included, that no longer
    holds the question as a `secret_question` under its key, and when it
    leaves the screen (`clearEnded` in `createResponseStore`). A draft's
    answer that keeps the question keeps the value;
  - when no hook is mounted for the question any more (`useQuestion`);
  - when a change of `polling`, `sets`, `drafts` or the types drawn builds the
    state machine again, for a question still drawn from a handle of the
    machine it replaces too (`createUseJourney`, `end` in
    `createResponseStore`).
- **When a typed secret is still sent.** Until the clear has come, a submit can
  still send the secret. These are the limits:
  1. A change React has not applied has cleared nothing. Inside a `Suspense`
     that stays suspended, a question the host removed, or the state machine a
     changed option builds again, can still be as it was.
  2. A submit the host's own code makes while React is applying an update, or
     just as a submit settles, can come before the clear that goes with it. It
     can in the update that applies a rebuild (from a ref callback, say), in
     one that takes the question away or hands its hook another (from a layout
     effect's cleanup), and as a submit settles with the Journey still on its
     screen (from the host's transport, or from an effect as the answer is
     drawn).
  3. When a change of `journey` or `start` asks for another Journey, the
     Journey leaves its screen only once React runs the effect that asks
     (`createUseJourney`), and inside a hidden `Activity` only once that is
     shown. A submit made before then goes to the last Journey, the one the
     secret was typed for, and can carry it.
  4. Unmounting the component that calls `useJourney` clears nothing by
     itself: a question drawn elsewhere from its handle still holds its
     secret, and a submit sends it.
  5. What is typed after a rebuild into a question still drawn from a handle
     of the last state machine is held for that handle, through later rebuilds
     too, and a submit through that handle sends it.
  6. Before React 19.2, a question removed while a `Suspense` hides it counts
     as mounted, for a submit and for its `setValue` alike, until React runs
     the passive effects of the commit that removed it (`useQuestion`). That
     outlasts the commit: a visitor's own click or key press can land in it.
     It has no fixed length, and a busy page makes it longer.

  A case like these is accepted where all three of these hold: the secret goes
  only to the Journey and the screen it was typed for; 0.1.0 does the same, or
  the case exists only with this hook or with a handle from before a change;
  and this record states it. That rule, and with it the second limit for all
  but a rebuild, was ruled by the operator, 2027-01-01. That the first, third,
  fourth and fifth are accepted, and the second for a rebuild, was ruled by the
  operator, 2027-01-01. That the sixth is accepted was ruled by the operator,
  2026-12-31, and for as long as this Note says it lasts, 2027-01-01.
- **Taking `journey` and `start` away** asks for no other Journey. By itself
  it leaves the screen, and what was typed, as they were (`createUseJourney`).
- **A secret question's setter is one visit's.** Its `setValue` is a new
  function on each visit to its screen, and one kept past its visit, or after
  its hook is no longer mounted, records nothing (`useQuestion`, `typeSecret`
  in `createResponseStore`). Another question's, kept so, still records under
  its key until a rebuild, as in 0.1.0 (`setResponse` in
  `createResponseStore`): where a later screen holds that key, it reaches the
  question there, a secret one included.
- **Two hooks mounted for one question hold one value.** What is entered
  through either is in both, and unmounting either leaves the other's. For a
  secret question, a second one mounted later is empty until React runs its
  effects, and then takes what the first holds (`typeSecret` and
  `shareSecret` in `createResponseStore`).
- **What a host does with the `value` it is handed** - logging it, say - is
  the host's, as Decision 8 has it for a replacement component.

These rules hold for the elements the registry draws too, so a host that
changes nothing sees these answers change. That each stands was ruled by the
operator, 2026-12-31, or, where the item ends with that date, 2027-01-01. For a
question that is not secret there is a rule, ruled by the operator, 2027-01-01:
a difference from 0.1.0 is accepted where no answer goes to another Journey or
screen where 0.1.0 did not send it, what is shown matches what is sent, and
this record states it.

- A secret question that an `Activity` hides is sent in a submit and then
  cleared, where it was left out and could stay.
- A secret question's `setValue` is a new function on each visit, and one kept
  past its visit, or after its hook is no longer mounted, records nothing.
- A component that sets a secret as it mounts has it sent, where it was
  dropped. One case stays dropped, in development alone: before React 19.2,
  `StrictMode` runs a component's effects twice, and one whose own cleanup
  empties the value can lose the second.
- A secret whose question an answer takes off the screen, or whose screen the
  Journey leaves, is gone when the question returns, where a question that
  React had not redrawn kept it.
- A secret question still drawn from a handle the host kept is emptied by the
  first rebuild after that handle, where it kept what was typed (2027-01-01).
- A text question whose host keeps the last screen's handle until the next
  screen arrives, past a rebuild or a change of Journey, shows there what a
  submit sends, where it could show the old value and send the new. That is
  the value the server presents, or, where another Journey's screen has the
  same key, what the visitor had typed, which can carry to it.
- Where a submit or a Back is answered with another Journey's screen of the
  same key, a question there that is not secret, and that nothing was entered
  in, shows the value that screen presents, which is what a submit sends; it
  went on showing the last Journey's value while a submit sent the new one.
  Findings that name another Journey and leave the screen up have it show what
  the screen presents by then too, under the rule above (2027-01-01).
- A response to a question that is not secret, set while an `Activity` hides
  it, as it mounts or just after, shows; one question drawn twice updates in
  both places; and a question that changes between a secret and another type
  does not carry its value over.
- A question that changes between a secret and another type gets another
  `setValue`, where it kept the same one (2027-01-01).
- Where a screen draws one key as both a secret question and another, a value
  set through either goes to the first of the two alone, but one set through
  the secret question never goes to the other (2027-01-01).

## Note, 2027-01-01: where the code does not do what a sentence above says

Each item names a sentence above by its section and a few of its words, and
says what the code does; where the two differ, the item is the one to read.
That the record is corrected before the next release was ruled by the
operator, 2026-12-31. The rest is this record's own reading, taken
2027-01-01, and it decides nothing. Every cite of this package's code in this
Note was read at `6bf8ab5`, unless it names another commit. The record stays
`proposed`.

The sections "Which part of the package does it", "A default component does it,
so a host's own does not", "Each state machine is on its own" and "What an
element of a host's own type holds" are rules for reading every sentence above.
The sentences under each are the ones it matters most to, not all of them. The
other sections correct one sentence, or a few, at a time.

**When it was written**

- The opening's "because none exists yet", and Context's "A React or React
  Native host has no renderer": both are of 2026-12-11. The code this record
  describes has landed since, and the Notes above cite it.

**Which part of the package does it**

The record says "the client", "the package" or "the core" of work that
different parts do. Each such sentence is read of the part that does the work.
A host with no React has the core's part and a transport's, and does the rest
itself. A host that lays a screen out itself does the `Journey` component's
part, and draws each element itself.

| Part | What it does |
|---|---|
| the core (`createJourneyMachine` in `src/core/journey.ts`) | hands the transport the sets on every request, checks each answer, marks a screen blocked and refuses its submit, asks to go back only where `moves.back` is true, puts no response it is handed in its snapshot, leaves the drawn screen's secret questions out of a draft, and polls a waiting Journey while something subscribes and polling is not paused |
| the transport (`graphqlTransport`, or a host's own) | sends each request and the sets in it, and settles with the server's answer or rejects with a `JourneyError` whose kind says what went wrong |
| the hooks (`createUseJourney` in `src/hooks/use-journey.ts`, `createResponseStore` in `src/hooks/responses.ts`, `useQuestion`) | hold what a visitor types, read it for a submit, ask for a draft, where drafts are on, when a question that is not secret is answered, clear a secret, and pause polling in the background |
| the default components (`defaultComponents` of each binding) | draw an element as its fields say and the findings that name it, resolve a URL, and read a datetime's zone |
| the `Journey` component of each binding | draws the screen's title, its progress, its other findings, the notice, its elements in order, and Back |

The sentences this matters most to:

- Decision 1's row for the core, "the secret and draft rules": a host with no
  React holds and clears what is typed into a secret question itself, since
  Decision 11's "held by that question's hook" and "the hook clears it" are
  the hooks'.
- Decision 5, "the sets of element types its registry draws": the names are
  not read from what is drawn. `riddler.screens/2` is always named, whatever a
  registry or the core's option `draws` holds, and then what `sets` holds
  (`supportsFor` in `src/core/journey.ts`). A host that draws fewer of
  riddler's types is still sent the others, and each blocks its screen; a type
  a host registers without naming its set in `sets` is not named.
- Decision 5, "Every request the client sends names, in riddler_graphql's
  `supports` argument", Decision 12, "A Journey that answers
  `DRAFT_NOT_SUPPORTED`", Decision 13, "The client treats them as one", and
  Consequences, "a server it talks to must carry riddler_graphql 0.2.0 or
  later": true of `graphqlTransport`. A host's own transport is handed the
  sets, and what it sends, and to what server, is its own. The core turns
  drafts off, or makes the Journey `refused`, only where that transport rejects
  with the kind `draft_not_supported` or `refused` (`sendDraft` and `rejected`
  in `createJourneyMachine`).
- Decision 5, "shows it with the notice of Decision 7": the `Journey`
  component does.
- Decision 6, "the responses read for a submit, a button's outcome": the hooks
  read the responses, and the `press` a component is handed the outcome
  (`ElementView` in `src/hooks/elements.ts`). The core's `submit` passes on the
  outcome and the responses it is handed, a response to no question on the
  screen included (`createJourneyMachine`).
- Decision 9, "registering a component for each by hand": a host with no React
  names the type in `draws` and its set in `sets` (`JourneyMachineOptions`).

**A default component does it, so a host's own does not**

What the record says of how an element is drawn is said of the default
component of its type. A component a host registers, for a type of its own or
in place of a default, is handed `ElementProps` (`src/hooks/types.ts`) and does
only what it is written to do, and so does a screen a host lays out itself.
What no component can undo is what the core and the hooks do.

The sentences this matters most to:

- Decision 6, "the React Native `row` lays its children out side by side
  itself, with `align`, `justify` and a child's `weight` as flex": the default
  `row` lays out the line, `align` and `justify` (`DefaultRow` in
  `src/native/components.ts`). A child's `weight` is made `flex` by that
  child's own default (`weighted`), so a host's component inside a row reads
  `element.weight` itself. What the Notes on the React Native components and on
  the image and divider say of a `weight` as `flex` is read the same way.
- Decision 6, "Each draws plain semantic HTML with `data-riddler-*`
  attributes": each element's own default writes them, `data-riddler-weight`
  included (`marks` in `src/react/components.ts`), so a stylesheet that selects
  on one finds it on a host's component only where that component writes it.
- Consequences, "owns that component's look, its accessibility and what it
  does with a value it is handed": it owns the rest of what the default did
  too, such as drawing the findings, `heldText`, and a button as disabled on a
  blocked screen.
- The opening's "the client sends a datetime as the instant", and Decision
  15's "The client sends the wall time picked with the offset": the default
  `text_question` does (`DefaultTextQuestion` in each binding's
  `components.ts`). A host's own component, `useQuestion`, `setResponse` and
  the core add no offset.
- The Note on the DOM components, "A finding is drawn beside the element its
  `elementKey` names", and its rules for image and link URLs: a default
  component does both. A host's own component is handed the findings, and the
  URL as the server sent it.

**Each state machine is on its own**

Each call of `useJourney`, each `Journey` component and each call of
`createJourneyMachine` has a state machine of its own, and a change of `sets`,
of the types drawn, of `drafts` or of one of the three `polling` numbers builds
another in its place (`createUseJourney`). What the record says happens once,
one at a time or from then on is said of one state machine. One built by such a
change, for the same `journey` or `start`, waits for the last one's start or
resume to settle and takes the Journey it holds, and nothing else.

The sentences this matters most to:

- Decision 12, "One draft is in flight at a time", and Decision 14, "One poll
  is in flight at a time": a draft or a poll still in flight on a state machine
  that was replaced holds back none on the next. On one state machine, a poll
  that a later `start` or `resume` overtook can still be in flight when the
  next is sent, and its answer is dropped (`call` in `createJourneyMachine`).
- Decision 12, "turned off for the rest of it", the opening's "turned off for a
  Journey", and the Note on the draft, "a resume of any of them keeps them
  off": the state machine that was answered so remembers it
  (`createJourneyMachine`). On another, drafts are on until the Journey answers
  so again.
- Decision 7's "Back stays available", and Decision 8's "a `press` that submits
  its outcome": a submit or a Back asked for while the state machine's latest
  start, resume, read, submit or Back has not settled is ignored, and is not
  sent later (`submit` and `back` in `createJourneyMachine`).
- The Note on the DOM components, "a host that shows one reads the status from
  `useJourney`": from the one it lays its screen out with, in place of the
  `Journey` component. One called beside a `Journey` component is another state
  machine, which asks the server itself, and given `start` starts another
  Journey.

**What an element of a host's own type holds**

An element of a host's own type may hold elements of its own. Its component is
handed `children` null and draws them itself (`ElementView`). Of those it holds
under `elements`, the one field any walk reads, some of what the record says of
every element is true, and some is not:

- Decision 6, "Every walk the client makes is a walk of the tree, to any
  depth", Decision 9, "An element of any type not registered", and the
  opening's "with the fallback for anything unregistered": the walk that blocks
  a screen enters a `group` and a `row` alone (`undrawnElements` in
  `src/core/guards.ts`). An element inside a registered host type blocks
  nothing, whatever its type.
- Decision 10, "at any depth": of a `group` or a `row`. What an element of
  another type holds is not checked (`areElements`), so a `secret_question`
  there that carries a `value` is not refused; `useQuestion` does not answer
  that value (`initial` in `createResponseStore`).
- The other walks do enter it. A question there is the screen's. In a React
  host a submit carries the value that one that is not secret presents, or the
  one set for it, whether the host's component draws it or not (`collect` in
  `createResponseStore`), and a draft leaves out a secret one (`withoutSecrets`
  in `src/core/journey.ts`). An element of a host's own type that has a key is
  a question too (`questionKey` in `src/hooks/responses.ts`).
- The Note on the DOM components, a finding "that names an element the client
  does not draw, is drawn above the screen's elements": not one that names an
  element inside a registered host type, whatever that element's type. The
  package draws that finding nowhere, and the handle's `findings` holds it
  (`screenFindingsOf` in `src/hooks/screen.ts`).

**The transport**

- Decision 3, "Nothing in the core knows GraphQL": true of the seam
  (`JourneyTransport` in `src/core/transport.ts`) and of the state machine
  (`createJourneyMachine` in `src/core/journey.ts`). The built-in transport
  and its documents are in the core too (`graphqlTransport` in
  `src/core/graphql-transport.ts`; `src/core/graphql-documents.ts`).
- Decision 3, "settles with the core's envelope or rejects", and Decision 4,
  "null by null". The schema file lets `journey`, `startJourney`,
  `submitJourney` and `goBack` each answer null, and `JourneyTransport`'s
  results are not nullable: a transport turns a null there into a rejection.
  `graphqlTransport` rejects with the kind `transport`. Where an adapter
  settles with null instead, the Journey is `failed`, or, for a draft, the
  null is dropped (`showAnswer`, `showPayload` and `presentDraft` in
  `createJourneyMachine`).
- Context, "answering a union": the query does. A mutation answers a payload,
  which holds such an answer, or null, beside a list of findings.
- A payload's own `answer` may be null, but a payload that leaves it out fails
  the guards (`isPayload` in `src/core/guards.ts`). One that passes them and has
  findings is a refused move, and the drawn screen stays, or, where none is
  drawn, the Journey is `failed` with those findings. With no findings and a
  null `answer` the Journey is `failed` (`showPayload`).
- The signatures' `JourneyError`, which names `refused` and
  `draft_not_supported`, and the first item of "What this does not decide".
  The type names the kinds below, and is still open to another string; its
  constructor takes the kind and a message (`JourneyError` in
  `src/core/transport.ts`). `graphqlTransport` rejects with them so
  (`errorFor`, and `post` in `graphqlTransport`):

  | Kind | What it is for |
  |---|---|
  | `refused` | the error code `NO_SUCH_JOURNEY` |
  | `invalid_scope` | the error code `INVALID_JOURNEY_SCOPE` |
  | `draft_not_supported` | the error code `DRAFT_NOT_SUPPORTED` |
  | `transport` | anything else: another code or none, a null root answer, a status outside 2xx whatever its body holds, a body that is not a GraphQL response, a request that could not be made or got no answer |

  An error code that is a name every JavaScript object has, such as
  `constructor`, is given none of these kinds: the kind is the value such an
  object has under that name, not a string, and the message is that value's
  text (`errorFor`).

- What a rejection does to the Journey. `refused` makes it `refused`, and any
  other kind makes it `failed`, but for these: a submit or a Back rejected
  with `transport` keeps the drawn screen, a read of a waiting Journey
  rejected with `transport` keeps the waiting answer (`rejected` in
  `createJourneyMachine`), and a draft's rejection shows nothing, as the Note
  of 2026-12-11 on the draft says.
- The signature of `graphqlTransport`'s `fetch`, `typeof globalThis.fetch`.
  The option is the part of `fetch` the transport uses, written out because
  the core is typechecked with no DOM library (`graphqlTransport`):

  ```ts
  fetch?: (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  ```

- The Note of 2026-12-11 on the secret rule, "naming at most an HTTP status
  and an error code": a message can also name the root field that answered
  null (`post` in `graphqlTransport`), and for an error code such as
  `constructor` it is the text given above.

**The types, and a type the client does not draw**

- Decision 4's table, `submit.schema.json` and `finding.schema.json` "read
  beside the first": no type comes from either, and nothing here reads what
  they say. They are vendored with the first, and the gate holds each to its
  recorded hash (`verify` in `scripts/vendor.mjs`).
- Decision 4, "one union discriminated on `type`, with a last member for an
  element of any other type": `RiddlerElement` is the union of riddler's
  types, and is discriminated on `type`. The last member, and a host's own
  types, are `JourneyElement`'s, as the signatures give it. That member's
  `type` is any string, so a `JourneyElement` narrowed on `type` can still be
  it (`src/core/elements.generated.ts`).
- Decision 4's "Decision 7 applies to it", Decision 9's "a later riddler's,
  takes the fallback" and Consequences' "until then the fallback hides it,
  blocks the submit and leaves Back available": true of a screen that is
  answered as a screen. Where no set the client names holds the type, the
  answer is Decision 5's waiting one, drawn as the notice with no Back. And
  "drawn only after a re-vendor and a release" is said of the package's own
  defaults: a host can register a component for the type and name its set
  before then (`registry` in `src/hooks/use-journey.ts`).
- Decision 5, "is answered as a `JourneyWaiting`", and the second worked
  example's "is answered the `unsupported_elements` waiting answer": unless the
  server's host answers a fallback screen of its own in its place, as the
  Amendment that sentence cites says. The answer to a draft is not fitted to
  the sets where the server's host module exports `present/2` (the same
  Amendment, its table), so it can hold a type no named set holds, and the
  fallback applies.
- The signatures' `useJourney`, a function: each binding declares it a
  constant of that function's type (`src/react/binding.ts`,
  `src/native/binding.ts`).

**The guards**

- The opening's "trusting the server for the rest", Decision 10's "the fields
  of an element of a known type are not checked", the Note on the secret
  rule's "the one exception", and Consequences' "nothing finer". The guards
  also refuse a `secret_question` carrying a `value` (`carriesSecretValue` in
  `src/core/guards.ts`), a `group` or a `row` whose `elements` is not a list
  (`areElements`), and a finding whose `code` or `message` is not a string,
  or whose `elementKey` is there and is neither a string nor null
  (`isPayload`). A finding's other fields are not checked.
- Decision 10, "with the fields each requires": a field of an answer that the
  schema file lets be null may also be left out (`isAnswer`). One of them is not
  then read as null: a waiting answer with no `retryAfterMs` is asked again with
  no wait, so neither Decision 14's "after 3000 ms where the hint is null" nor
  its floor holds of it (`pollDelay` in `src/core/journey.ts`).
  `graphqlTransport` asks for that field on every request, and the type of an
  answer a host's own transport settles with requires it (`JourneyAnswer` in
  `src/core/envelope.ts`).
- Decision 10, "An answer that fails a guard puts the Journey in the `failed`
  state", and the Note on the secret rule's "the Journey is `failed` with a
  fixed message": any answer but a draft's, which is dropped (`presentDraft`).
- Decision 10, "are not checked at run time", and Consequences' "an element of
  a known type with a malformed field is drawn as the server sent it": true of
  the guards. The default components check what they draw, in both bindings. In
  place of an element, one draws only the findings that name it, or nothing,
  for a heading whose `text` is not a text or is blank, or whose `level` is not
  a whole number from 1 to 6 (`DefaultHeading`); an image whose `src` is not
  drawn (`DefaultImage`); a link whose `href` is not drawn, or whose `label` is
  not a text or is blank (`DefaultLink`); and a button whose `outcome` is not a
  text, or is one the screen does not offer (`DefaultButton`). The list in the
  Note on the DOM components of when a default draws no markup is read with
  these. Any other malformed field is drawn as far as the default can, which
  need not be as it was sent, and drawing one can throw, such as a button's
  `label` that is an object. None of this blocks the screen.
- The Note on the DOM components, "`authorMessage` where it has one", and the
  "Where absent" of its text props: a blank text counts as absent (`present`
  in `src/hooks/screen.ts`).

**The fallback, and what may be submitted**

- Decision 2, "What a visitor may submit is read from `moves`": the `Journey`
  component draws Back from `moves.back`, and inside it the default `button`
  is drawn only where `moves.outcomes` lists its outcome (`DefaultButton` in
  `src/react/components.ts` and in `src/native/components.ts`). The core's
  `submit` does not check the outcome it is handed against that list
  (`createJourneyMachine`), so the `press` a host's own button is handed
  submits the element's outcome whether it is listed or not.
- Decision 7, "The bindings draw a notice and every button disabled", and the
  Note on the DOM components' "every button is drawn disabled": the `Journey`
  component draws the notice, and the default `button` is the one drawn
  disabled. A host's own button is handed `blocked` and draws itself. The core
  refuses the submit whatever is drawn.
- Decision 8's table, "the core derives the types drawn from the registry's
  keys": the hook hands the registry's keys to the core, as the option
  `draws` (`createUseJourney` in `src/hooks/use-journey.ts`). A host with no
  React passes its own.
- The signatures' comment on `blocked` in `JourneyHandle`, "True when the
  drawn screen holds an element the registry does not draw": it is also true
  for a waiting answer whose `reason` is `unsupported_elements`
  (`showAnswer`).

**The secret rule**

When a typed secret is sent, when it is cleared and when it can still be sent
are as the Note of 2026-12-31 on the question hook says. Read with it:
Decision 8's "the hook clears the typed value after a submit", Decision 11's
"clears it after a submit, refused or taken", the first worked example's "the
input is empty afterwards", and the Note on the React Native components' "is
empty again after a submit".

- Decision 11, "every other question's value goes to the core's responses":
  the core's snapshot holds no responses. The hooks' store holds them
  (`createResponseStore` in `src/hooks/responses.ts`), and the core is handed
  them for a submit or a draft (`JourneyMachine` in `src/core/journey.ts`).
- Decision 8's "that question's own hook", and Decision 11's "that question's
  hook": it is `useQuestion`, exported since (`src/hooks/question.ts`). With
  none mounted for a secret question, `setResponse` drops the value
  (`setResponse` in `createResponseStore`). So Consequences' "with one hook or
  one component" needs `useQuestion` beside `useJourney` where a host lays out a
  screen that holds a secret question.
- Decision 11, "`setValue`, which is `setResponse` for that element's key",
  and the signatures' comment on `setValue`: not so of a secret question,
  whose `setValue` is for one visit, as that Note says (`useQuestion`). Their
  comment on `value`, "the response held for its key", is read with that Note's
  "or else the value the server presented".
- Decision 11's "never in a snapshot, a state, an error", Decision 8's "never
  carry a secret question's response", and the Note on the draft's "Nothing
  the visitor typed is in the snapshot": each is of what the package itself
  puts there, and the state meant is the Journey's, since the question's hook
  holds the value in React state of its own (`useQuestion`). What a server or
  an adapter hands over is kept as handed: a finding's message, a field of an
  answer this package does not know, a presented `value`, the message of a
  `JourneyError` (`showAnswer`, `showPayload` and `rejected` in
  `createJourneyMachine`). One that writes there what a visitor typed puts it
  in the snapshot.

**The draft, a refusal and a poll**

- The Note on the secret rule, "which the core does not send yet", and the
  Note on the draft, "which the hooks have yet to call": the core sends it,
  and the hooks call it where the host turned drafts on (`setResponse` in
  `createResponseStore`).
- Decision 12, "It is off unless the host turns it on": and where the transport
  has no `draft`, whatever the host's `drafts` says (`draftable` in
  `createJourneyMachine`).
- Decision 12, "what the visitor has typed is kept", and the Note on the
  question hook, "A draft's answer that keeps the question keeps the value": a
  typed secret is kept only while the hook that holds it stays mounted
  (`useQuestion`). An answer that leaves the question on the screen, a draft's
  or findings a Back is refused with, can have the `Journey` component or a
  default component mount it again, and it then starts empty, unless another
  hook mounted for it holds the value. Examples, not all: the answer moves the
  question into or out of a `group` or a `row` (`ElementList` in
  `src/hooks/elements.ts`); the number of findings drawn above the elements
  changes (`Journey` in each binding's `journey.ts`); on the DOM, a `group`
  around it gains or loses its title (`DefaultGroup` in
  `src/react/components.ts`). A host that calls `useQuestion` in a layout of
  its own decides what stays mounted. What was entered in a question that is
  not secret is kept through all of these, in the hooks' store
  (`createResponseStore`).
- The Note on the draft, "The same key is how a binding tells a re-present
  from a step": a question's hook also reads which Journey it is, and a
  secret question's which visit to the screen (`placeOf` in
  `src/core/journey.ts`).
- Decision 13, "a refusal mid-Journey ends what the client may show": not a
  draft's, which leaves the screen drawn, as the Note on the draft says of
  every failed draft. And "retries either": the package does not ask again by
  itself, but a changed option that builds the state machine again asks for
  the Journey again, a refused one included (`createUseJourney`).
- The Note of 2026-12-31 on the polling option, "The Journey it held is read
  again, not started again": where it held none, as after a start the transport
  rejected, the Path is started again. Where the host has taken `journey` and
  `start` away since, nothing is asked, and the Journey is `idle`
  (`createUseJourney`).
- The first worked example, "are both shown the same refused state": both
  have the status `refused`, for which the `Journey` component draws nothing,
  as the Note on the DOM components says.
- Decision 14, "Polling stops on a screen, on done, on a refusal": and where
  the Journey is `failed` (`shouldPoll` in `createJourneyMachine`).
- Decision 14, "it pauses while the page is hidden or the app is in the
  background, asking once on return": the React bindings do it, through
  `useJourney` (`watchVisibility` in `src/react/visibility.ts`, `watchAppState`
  in `src/native/app-state.ts`, `createUseJourney`), and React Native's
  `inactive` state pauses too. A read still in flight on the return stands for
  that one (`resumePolling` in `createJourneyMachine`). A host that drives
  `createJourneyMachine` itself calls `pausePolling` and `resumePolling`.

**A datetime's zone**

- The opening's "a host passing a `timeZone` to override it", the signatures'
  comment on `timeZone`, and the second worked example's "A host that passes
  `timeZone="America/New_York"`": `timeZone` alone changes nothing (`hostZone`
  in `src/hooks/datetime.ts`), as the Note on the DOM components says of
  Decision 15. That host also passes a `zoneOffset`, which answers `-300` for
  the wall time picked; without it, the device's own offset is sent.

**A URL**

- The Note on the DOM components, "a URL holding a space, a control character
  or a backslash": a control character there, and in a `baseUrl`, is one up to
  U+001F, or U+007F. One from U+0080 to U+009F is not refused
  (`unsafeCharacters` in `src/hooks/urls.ts`).
- The Note on the DOM components, "is not drawn where there is no `baseUrl` or
  where `baseUrl` is not an `https:` URL": nor where `baseUrl` has a user name
  before its host, or holds a space, a control character or a backslash
  (`originOf` in `src/hooks/urls.ts`).

**React Native**

- The Note on the React Native components, "React Native ties no `Text` to an
  input": on Android a `TextInput` takes `accessibilityLabelledBy`
  (`TextInput` of react-native 0.89.0). The package does not set it, and names
  each control as that Note says (`controlName` in
  `src/native/components.ts`).
- The Note of 2026-12-31 on the image and divider, "is only as wide as the
  finding's text or the group's other elements, and has no width where the
  group holds nothing else": the group's title, and the findings that name
  the group, are drawn with them and give a width too (`DefaultGroup` and
  `withFindings` in `src/native/components.ts`). It has no width only where
  nothing drawn there has one of its own. A `banner` is as that Note says.
- The same Note, "with other elements beside it the row runs past its edge":
  where one of them has a width and no `weight`. One that has a `weight` is
  given what the full-width one leaves of the row, which is nothing, so it has
  no width (`weighted` and `imageSizes`).
- The same Note, "It now takes its `size`'s height": a `banner` has no height
  of its own, and takes the height its 3 to 1 shape gives it (`imageSizes`).

**The question hook**

- The Note of 2026-12-31 on it, "The rest of this Note is this record's own
  reading": the rest is what that Note does not say was ruled.
- "`value` is what the visitor has entered, or else the value the server
  presented": where the same Journey answers the same screen key with a new
  presented value, a question that is not secret, and that nothing was entered
  in, goes on showing the first one, and a submit sends the new one
  (`useQuestion`, `collect` in `createResponseStore`). It shows the new one
  once its hook is mounted again, or the state machine is built again. 0.1.0
  does the same.
- "where a question that React had not redrawn kept it": 0.1.0 also kept a
  secret, even once React had redrawn the screen, where a Back was answered
  with another Journey's screen of the same key, and a submit sent it to that
  Journey (`ElementList` in `src/hooks/elements.ts`, read at `969daf0`). It is
  cleared there now.

**What is still open.** Of "What this does not decide", the first item is
answered by the table of kinds above. The second is answered by `polling`, in
the Note of 2026-12-31 on it, and by `unknownText` and what is said of classes
in the Note on the DOM components, which also answers the third. Of the
fourth, the versions are the peer ranges in `package.json`, `react` 18.2 or 19
and `react-native` 0.79 or later; a device or simulator run is still open, and
so is the fifth item.

## Note, 2027-01-02: changes from 0.1.0 the question hook's list leaves out

The Note of 2026-12-31 on the question hook ends with a list of what changes
from 0.1.0, introduced by "a host that changes nothing sees these answers
change". The items below are among what that list leaves out, or says only in
part; neither the list nor this Note is offered as every difference. This Note
decides nothing: what it says of a secret follows from that Note's rules on
when a secret is sent and cleared, on its setter, and on two hooks mounted for
one question. This package's code is read at `c2d3315`, and 0.1.0's at
`969daf0`. The record stays `proposed`.

- **A secret question React removes, or mounts again.** 0.1.0 stopped reading
  a question in a passive effect, which can run after the update that removed
  it (`useQuestion` in `src/hooks/responses.ts`, at `969daf0`). So a submit
  made from a layout effect of that update, or just after it, could still send
  what was typed, where the screen drawn by then held a secret question of the
  same key (`collect` in `createResponseStore`). It is now cleared in the
  update itself, unless another hook mounted for the question holds it
  (`useQuestion` in `src/hooks/question.ts`). The limits that Note gives still
  hold, the second and the sixth above all.
- **An answer that names another Journey.** Where a Back was refused with
  findings that name another Journey, and the question stayed mounted, 0.1.0
  kept what was typed into a secret question, and the next submit sent it to
  that Journey. After a submit refused so, or answered with another Journey's
  screen of the same key, a submit made before the clear could do the same
  (`createUseJourney` in `src/hooks/use-journey.ts`, at `969daf0`). It is now
  cleared as the answer is taken, before anything that subscribes is told
  (`locate` in `createJourneyMachine`, `clearEnded` in `createResponseStore`).
- **A secret question's `setValue`.** It records only through the hook that
  answered it: while that hook stays mounted, on that visit, and while the
  question is a secret one (`useQuestion`, `typeSecret` in
  `createResponseStore`). So one kept from before the question took another
  type records nothing while it has that type, and neither does one handed to
  a component that React has not mounted yet. In 0.1.0 each recorded under the
  question's key, where a question of that key was mounted or was not a secret
  one (`setResponse` in `createResponseStore`, at `969daf0`).
- **A secret question hidden by an `Activity`.** Its `setValue` records while
  it is hidden, since it is still mounted. In 0.1.0 it was not, and the
  `setValue` did not reach it (`useQuestion`, at `969daf0`).
- **One question drawn twice**, or one key that a screen lists as two questions
  that are both secret or both not. More changes than that both places update.
  0.1.0 kept one hook for a key, the last to run its effects (`attach` in
  `createResponseStore`, at `969daf0`). Only that one took what was entered,
  and for a secret question only its value was sent, and cleared after a
  submit; once it was removed or hidden by an `Activity`, no value was sent
  until a hook ran its effects again. Every hook mounted for the question now
  holds its value, so a secret question is sent whichever copy it was typed
  into, a copy added later takes it, removing one copy keeps it while another
  holds it, and a submit clears them all (`mounted`, `shareSecret` and
  `clearSecrets` in `createResponseStore`).
- **A question under a key that held something else.** An answer that keeps the
  screen, a draft's or a Back's say, can turn an element that takes no
  response, such as a heading, into a question under the same key. In 0.1.0 the
  element's hook outlived the change with the value it had, so a question that
  is not secret was blank, or showed an older value, while a submit sent what
  the server presents (`useQuestion`, at `969daf0`). The hook now starts afresh
  there, as it does where a secret question becomes another (`useQuestion`).
  That Note gives a rule for a question that is not secret, ruled by the
  operator, 2027-01-01; that this item comes under it is this record's reading.
- **A question of an earlier screen, still drawn.** Where a host goes on
  drawing the `children` of a screen the Journey has left, a question there
  that is not secret now shows what is entered in the later screen's question
  of the same key, where that one is not secret either, as two hooks of one key
  do (`mounted` in `createResponseStore`). In 0.1.0 it stayed as it was. What a
  submit sends is the same. A rebuild of the state machine between the two
  parts them. That this comes under the same rule is this record's reading too.
