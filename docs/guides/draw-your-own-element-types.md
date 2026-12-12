# Draw your own element types and replace a default

The component registry maps an element type to the component that draws it:
the package's defaults, with the `components` you pass merged over them. You
can add a component for a type of your own and replace any default, a type
the package draws included.

This guide takes the branch-library onboarding's staff app, which draws a
branch map, a type of its own in the set `library.onboarding/1`, and
replaces the package's button with its own.

## 1. Type your element

Add the element's shape to the core's `HostElements` interface by module
augmentation. The property name is yours; the element union then carries
the shape, in every entry point.

## 2. Write its component, and replace a default

A component in the registry is handed `ElementProps` for its own element:
the `element`, whether the screen is `blocked`, the `findings` that name it,
and, as they apply, a question's `value` and `setValue`, a button's `press`,
and a `group`'s or a `row`'s `children`.

## 3. Register it and name its set

Pass the component under the type's name in `components`, and the set that
holds the type in `sets`. Every request then names
`supports: ["riddler.screens/2", "library.onboarding/1"]`. The server
presents your type only to a client that names its set; the set and the
type's server half are yours and riddler's.

<!-- sample: native-host-types.tsx -->

```tsx
import {
  type ElementProps,
  graphqlTransport,
  Journey,
  type RiddlerElement,
} from "@riddler/react/native";
import { Pressable, Text } from "react-native";

declare module "@riddler/react/core" {
  interface HostElements {
    branch_map: { type: "branch_map"; key: string; label: string };
  }
}

type BranchMapElement = { type: "branch_map"; key: string; label: string };
type ButtonElement = Extract<RiddlerElement, { type: "button" }>;

function BranchMap({ element }: ElementProps<BranchMapElement>) {
  return <Text accessibilityRole="image">{element.label}</Text>;
}

function StaffButton({ element, blocked, press }: ElementProps<ButtonElement>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked }}
      disabled={blocked}
      onPress={press}
    >
      <Text>{element.label}</Text>
    </Pressable>
  );
}

const transport = graphqlTransport({ url: "https://library.example/api/graphql" });

export function BranchOnboarding({ journey }: { journey: string }) {
  return (
    <Journey
      transport={transport}
      journey={journey}
      sets={["library.onboarding/1"]}
      components={{ branch_map: BranchMap, button: StaffButton }}
    />
  );
}
```

The `StaffButton` replaces the package's `button`. On a blocked screen it
is handed `blocked: true` and draws itself disabled, and if it called
`press` anyway, the core would refuse the submit before the transport. A
replacement cannot drop the fallback for an unknown type, Back, or the rule
that keeps a secret question's value out of the Journey's state; those live
in the core and the hook. What it draws, how it is announced, and what it
does with a value it is handed are yours.

## What `HostElements` decides

`HostElements` decides whether a `ComponentMap` literal compiles: a literal
naming a type that neither riddler's element union nor your augmentation
holds is refused at compile time. At run time the registry draws any type
you pass a component under, augmented or not.

An entry that holds no component is dropped from the registry, so its type
takes the fallback rather than counting as drawn. Under TypeScript's
`exactOptionalPropertyTypes` a literal that leaves a type `undefined` is
refused at compile time, so that run-time guard is for a JavaScript app and
an app compiled without that flag.

## Wrap a default

`defaultComponents` holds the package's defaults by type. Each is a function
of its own element's props, so you can read one back out and draw it inside
your own markup, with no cast:

<!-- sample: react-wrap-default.tsx -->

```tsx
import {
  type ComponentMap,
  defaultComponents,
  type ElementProps,
  type RiddlerElement,
} from "@riddler/react";

type TextElement = Extract<RiddlerElement, { type: "text" }>;

export function NoticeText(props: ElementProps<TextElement>) {
  const Text = defaultComponents.text;
  return (
    <div className="library-notice">
      <Text {...props} />
    </div>
  );
}

export const components: ComponentMap = { text: NoticeText };
```

`@riddler/react/native` exports `defaultComponents` too, with its own
defaults.

## Result

The staff app draws the branch map with its own component and every button
in its own style, and a build that registers no `branch_map` component
shows the notice in its place (see
[When the client does not know a type](when-the-client-does-not-know-a-type.md)).
