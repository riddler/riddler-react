/**
 * Types for the element-type generator, so a test runs the same
 * implementation the generator command runs.
 */

export interface ElementArm {
  readonly type: string;
  readonly then: Record<string, unknown>;
}

export interface SchemaSource {
  readonly file: string;
  readonly repository: string;
  readonly tag: string;
  readonly commit: string;
}

export function elementArms(schema: unknown): ElementArm[];
export function renderElementTypes(schema: unknown, source: SchemaSource): string;
