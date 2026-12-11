// A host's own element type reaches the element union only where the host
// augments it (ADR-0001, Decision 9). The augmentation itself is proven in
// `test/host-types/`, compiled on its own by the typecheck script; this file
// is in the main compilation, and holds that the augmentation there does not
// leak into it.

import { describe, expect, it } from "vitest";
import type { JourneyElement } from "../src/core/index.js";

/** True exactly when `A` and `B` are the same type. */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("a host's own element type", () => {
  it("is not in the union of a compilation that does not augment it", () => {
    const isolated: Equal<Extract<JourneyElement, { type: "branch_picker" }>, never> = true;
    expect(isolated).toBe(true);
  });
});
