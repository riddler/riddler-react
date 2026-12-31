// The state machine as a typed host meets it, through each of the three entry
// points: what its options take, and the internal scheduler refused.
// Compiled by the typecheck script beside `branch-picker.ts`.

import * as dom from "@riddler/react";
import {
  createJourneyMachine,
  type JourneyMachine,
  type JourneyMachineOptions,
  type JourneySnapshot,
  type PollingOptions,
} from "@riddler/react/core";
import * as native from "@riddler/react/native";

declare const transport: JourneyMachineOptions["transport"];

export const polling: PollingOptions = { floorMs: 2000 };
export const machine: JourneyMachine = createJourneyMachine({
  transport,
  draws: ["heading", "button"],
  sets: ["library.onboarding/1"],
  drafts: true,
  polling,
});
export const snapshot: JourneySnapshot = machine.getSnapshot();
export const both: JourneyMachine[] = [
  dom.createJourneyMachine({ transport, draws: [] }),
  native.createJourneyMachine({ transport, draws: [] }),
];

const scheduler = { schedule: (_task: () => void, _ms: number) => () => {} };
// @ts-expect-error: what times a poll is not an option
export const timed: PollingOptions = { scheduler };
// @ts-expect-error: nor is it one beside `polling`
export const timedBeside: JourneyMachineOptions = { transport, draws: [], scheduler };
