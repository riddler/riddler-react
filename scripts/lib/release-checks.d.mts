/**
 * Types for the release workflow's checks, so a test runs the same
 * implementation the workflow runs.
 */

export const NODE_FLOOR: string;
export const NPM_FLOOR: string;

export class Refusal extends Error {}

export function readManifest(root: string): { name: string; version: string };
export function checkTag(tag: string, manifestVersion: string): string;
export function checkOnBranch(root: string, branch: string): string;
export function checkNotOnRegistry(
  name: string,
  version: string,
  ask?: (address: string) => Promise<{ status: number }>,
): Promise<void>;
export function checkFloor(have: { node: string; npm: string }): void;
export function tarballName(name: string, version: string): string;
export function recordTarball(
  root: string,
  dir: string,
  listing?: (root: string) => Set<string> | string,
): { file: string; sha256: string; files: number };
export function verifyTarball(root: string, dir: string, recorded: string): string;
