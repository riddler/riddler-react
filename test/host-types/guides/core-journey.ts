import {
  createJourneyMachine,
  type JourneyMachine,
  type JourneySnapshot,
} from "@riddler/react/core";
import { transport } from "./core-transport";

/** Draws one state of the Journey: your own code, over whatever you draw with. */
type Draw = (snapshot: JourneySnapshot, machine: JourneyMachine) => void;

function open(draw: Draw) {
  const machine = createJourneyMachine({
    transport,
    // The element types your code draws. Any other blocks the screen it is on.
    draws: [
      "heading",
      "text",
      "image",
      "divider",
      "text_question",
      "choice_question",
      "boolean_question",
      "secret_question",
      "group",
      "row",
      "button",
    ],
  });
  // Called after every change, until `stop` is called.
  const stop = machine.subscribe(() => draw(machine.getSnapshot(), machine));
  return { machine, stop };
}

export function registerPatron(draw: Draw) {
  const opened = open(draw);
  void opened.machine.start({
    path: "patron_registration",
    scope: { kind: "branch", id: "central" },
  });
  return opened;
}

export function resumeRegistration(journey: string, draw: Draw) {
  const opened = open(draw);
  void opened.machine.resume(journey);
  return opened;
}
