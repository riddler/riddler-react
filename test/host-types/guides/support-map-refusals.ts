// Not a guide's sample: the compile-time refusals the guide to a host's own
// element types states. `HostElements` decides whether a `ComponentMap`
// literal naming a type compiles, and under `exactOptionalPropertyTypes` a
// type left `undefined` in one is refused.

import type { ComponentMap, ElementProps } from "@riddler/react";

declare const AnyElement: (props: ElementProps) => null;

// @ts-expect-error: a type no member of the union and no host augmentation names
export const unnamed: ComponentMap = { catalogue_card: AnyElement };
// @ts-expect-error: a type left undefined, under exactOptionalPropertyTypes
export const leftUndefined: ComponentMap = { text: undefined };
