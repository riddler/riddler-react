// A host's own element type, typed by module augmentation (ADR-0001,
// Decision 9), proven at the type level through every entry point.
//
// This file is compiled on its own (`tsconfig.json` beside it, run by the
// typecheck script) and is left out of the repository's main typecheck,
// because an augmentation reaches every file of the compilation it is in: it
// would change `JourneyElement` for every other test. The main typecheck
// asserts the opposite, that without it the union has no such member
// (`test/host-elements.test.ts`).
//
// The host is the library's, and its type is the branch picker the
// home-branch registration draws in the library's own set.

import type {
  ComponentMap,
  JourneyElement as DomElement,
  ElementProps,
  useJourney,
} from "@riddler/react";
import type { JourneyElement as CoreElement } from "@riddler/react/core";
import type { JourneyElement as NativeElement } from "@riddler/react/native";
import type { ComponentType } from "react";

declare module "@riddler/react/core" {
  interface HostElements {
    branch_picker: {
      type: "branch_picker";
      key: string;
      label: string;
      branches: { label: string; value: string }[];
    };
  }
}

type BranchPicker = {
  type: "branch_picker";
  key: string;
  label: string;
  branches: { label: string; value: string }[];
};

/** True exactly when `A` and `B` are the same type. */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** Compiles only when `T` is `true`. */
function holds<T extends true>(_proof?: T): void {}

holds<Equal<Extract<CoreElement, { type: "branch_picker" }>, BranchPicker>>();
holds<Equal<Extract<DomElement, { type: "branch_picker" }>, BranchPicker>>();
holds<Equal<Extract<NativeElement, { type: "branch_picker" }>, BranchPicker>>();

// A component written for the host's type is accepted by the registry, and
// is handed the host's element with its own fields typed.
const Picker: ComponentType<ElementProps<BranchPicker>> = (props) => {
  const firstBranch: string | undefined = props.element.branches[0]?.value;
  return firstBranch ?? null;
};
export const components: ComponentMap = { branch_picker: Picker };
export type Options = Parameters<typeof useJourney>[0];

// The hook's options take the host's components, and a component written for
// an element no member of the union matches is refused at its props.
export const options: Options = { transport: {} as Options["transport"], components };
// @ts-expect-error: no member of the union is a branch picker with a numeric key
export type Refused = ElementProps<{ type: "branch_picker"; key: number }>;
