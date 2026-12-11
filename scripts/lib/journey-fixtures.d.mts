/**
 * Types for the fixture checks, so a test runs the same implementation the
 * recording script runs.
 */

export function strayValues(body: unknown, forbidden: readonly string[]): string[];
export function heldSecrets(body: unknown): string[];
export function headerKeys(body: unknown): string[];
export function fixtureProblems(body: unknown, forbidden: readonly string[]): string[];
export function sessionValue(cookieValue: string, key: string): string | undefined;
