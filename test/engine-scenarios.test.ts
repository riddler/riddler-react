// The engine proof's scenarios (`test/engines/scenarios.ts`) run on the server
// runtime here, and each is held to the transition it exists to show. The
// proof compares two engines' logs and would agree just as well on a
// scenario that had stopped reaching its transition, so this suite is what
// keeps a zero-differences record meaning what the README says it means.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  type FixtureEntry,
  runScenarios,
  type ScenarioEvent,
  type ScenarioResult,
  type SnapshotSeen,
  scenarios,
} from "./engines/scenarios.js";

const fixturesDir = fileURLToPath(new URL("fixtures/journeys/", import.meta.url));
const record = JSON.parse(
  readFileSync(fileURLToPath(new URL("../conformance/engine-proof.json", import.meta.url)), "utf8"),
) as {
  scenarios: {
    scenario: string;
    node_events: number;
    node_transitions: number;
    requests: number;
  }[];
};

function loadFixtures() {
  const index = JSON.parse(readFileSync(`${fixturesDir}fixtures.json`, "utf8")) as {
    fixtures: FixtureEntry[];
  };
  const bodies: Record<string, unknown> = {};
  for (const entry of index.fixtures) {
    bodies[entry.file] = JSON.parse(readFileSync(`${fixturesDir}${entry.file}`, "utf8"));
  }
  return { entries: index.fixtures, bodies };
}

let results: ScenarioResult[] = [];
beforeAll(async () => {
  results = await runScenarios(loadFixtures());
});

function of(name: string): ScenarioEvent[] {
  const result = results.find((r) => r.scenario === name);
  if (result === undefined) throw new Error(`no scenario named ${name}`);
  return result.events;
}

const snapshots = (events: ScenarioEvent[]): SnapshotSeen[] =>
  events.flatMap((event) => ("snapshot" in event ? [event.snapshot] : []));
const requests = (events: ScenarioEvent[]) =>
  events.flatMap((event) => ("request" in event ? [event.request] : []));
const last = (events: ScenarioEvent[]): SnapshotSeen => {
  const all = snapshots(events);
  const final = all[all.length - 1];
  if (final === undefined) throw new Error("no snapshot");
  return final;
};
const screenOf = (snapshot: SnapshotSeen): unknown =>
  (snapshot.answer as { screen?: unknown } | null)?.screen;

describe("the engine proof's scenarios", () => {
  it("run every scenario the module lists, each to its end", () => {
    expect(results.map((r) => r.scenario)).toEqual(scenarios.map((s) => s.name));
    for (const result of results) {
      const threw = result.events.filter((e) => "step" in e && e.step.startsWith("threw"));
      expect(threw, result.scenario).toEqual([]);
    }
  });

  // Sabotage: adding a step to any scenario, or changing what the core
  // answers so that a scenario logs more or fewer events, without running the
  // proof again turns this red: the record's counts are a run's, and this
  // run is the same scenarios on the same engine as its server-runtime side.
  it("log on the server runtime exactly what the record's server-runtime side logged", () => {
    expect(record.scenarios.map((row) => row.scenario)).toEqual(results.map((r) => r.scenario));
    for (const [index, result] of results.entries()) {
      const row = record.scenarios[index];
      expect(
        {
          events: result.events.length,
          transitions: snapshots(result.events).length,
          requests: requests(result.events).length,
        },
        result.scenario,
      ).toEqual({
        events: row?.node_events,
        transitions: row?.node_transitions,
        requests: row?.requests,
      });
    }
  });

  it("answer every request with the fixture it was recorded for, and send supports on each", () => {
    for (const result of results) {
      for (const request of requests(result.events)) {
        expect(request.answeredWith, result.scenario).not.toBe("nothing");
        expect(request.supports, result.scenario).toEqual(
          expect.arrayContaining(["riddler.screens/2"]),
        );
      }
      for (const snapshot of snapshots(result.events)) {
        expect(snapshot.error?.message ?? "", result.scenario).not.toContain("answered with");
      }
    }
  });

  it("walk a start, a submit, a back and every screen to done", () => {
    const events = of("a start, a submit, a back and every screen to done");
    expect(requests(events).map((r) => r.field)).toContain("goBack");
    const screens = snapshots(events).map(screenOf);
    expect(screens).toContain("onboarding_integrations");
    expect(screens).toContain("onboarding_finished");
    expect(last(events).status).toBe("done");
  });

  it("read a Journey by its id, and read it again", () => {
    const events = of("a read of a Journey by its id, and a read again");
    expect(requests(events).map((r) => r.field)).toEqual(["journey", "journey"]);
    expect(last(events).status).toBe("screen");
  });

  it("keep the drawn screen with a finding placed on its element, then move on", () => {
    const events = of("a submit answered with findings, then taken");
    const refused = snapshots(events).find((s) => s.findings.length > 0);
    expect(refused?.status).toBe("screen");
    expect(refused?.elementFindings).toEqual(["birth_date"]);
    expect(last(events).status).toBe("done");
  });

  it("answer a missing Journey and another visitor's with the same refusal", () => {
    const events = of("the one refusal, for a missing Journey and for another visitor's");
    const refusals = snapshots(events).filter((s) => s.status === "refused");
    expect(refusals).toHaveLength(2);
    expect(refusals[0]?.error).toEqual(refusals[1]?.error);
    expect(refusals[0]?.error?.kind).toBe("refused");
  });

  it("fail a start under a refused scope as an invalid scope", () => {
    const events = of("a start under a scope the server refuses");
    expect(last(events).status).toBe("failed");
    expect(last(events).error?.kind).toBe("invalid_scope");
  });

  it("poll a waiting answer on its hint, on the fake scheduler, to done", () => {
    const events = of("a waiting answer polled on its hint to done");
    expect(events).toContainEqual({ scheduled: 5000 });
    expect(snapshots(events).map((s) => s.status)).toContain("waiting");
    expect(last(events).status).toBe("done");
  });

  it("wait the null-hint default, cancel on pause and read once on return", () => {
    const events = of("a waiting answer with no hint, paused and polled again on return");
    expect(events).toContainEqual({ scheduled: 3000 });
    expect(events).toContainEqual({ cancelled: true });
    expect(requests(events)).toHaveLength(2);
    expect(last(events).status).toBe("done");
  });

  it("keep a waiting answer when a poll fails in transit, schedule again, and draw the screen", () => {
    const events = of(
      "a waiting answer kept when a poll fails in transit, then polled to a screen",
    );
    const kept = snapshots(events).find((s) => s.error !== null);
    expect(kept?.status).toBe("waiting");
    expect(kept?.error?.kind).toBe("transport");
    expect(events.filter((e) => "scheduled" in e)).toHaveLength(2);
    expect(last(events).status).toBe("screen");
    expect(screenOf(last(events))).toBe("patron_details");
  });

  it("move a drawn screen to the refusal when a read is refused", () => {
    const events = of("a drawn screen read again and answered with the refusal");
    expect(snapshots(events).map((s) => s.status)).toContain("screen");
    expect(last(events).status).toBe("refused");
  });

  it("move a drawn screen to waiting when a submit is answered waiting, then poll to done", () => {
    const events = of("a submit answered with a waiting answer, polled to done");
    const statuses = snapshots(events).map((s) => s.status);
    expect(statuses.indexOf("waiting")).toBeGreaterThan(statuses.indexOf("screen"));
    expect(events).toContainEqual({ scheduled: 5000 });
    expect(last(events).status).toBe("done");
  });

  it("fail the Journey on an answer that fails the guards, copying nothing from it", () => {
    const events = of("an answer that fails the guards, failing the Journey");
    expect(last(events).status).toBe("failed");
    expect(last(events).error).toEqual({
      kind: "transport",
      message: "the payload is not a journey, an answer and a findings list",
    });
    expect(last(events).answer).toBeNull();
    expect(last(events).journey).toBeNull();
  });

  it("go Back from a blocked screen when moves.back is true, its submit still refused", () => {
    const events = of("Back from a screen the client cannot submit");
    const drawn = snapshots(events).find((s) => s.status === "screen" && s.blocked);
    expect(drawn?.undrawn).toEqual(["branch_map:branch_map"]);
    expect(requests(events).map((r) => r.field)).toEqual(["journey", "goBack"]);
    expect(last(events).blocked).toBe(false);
    expect(screenOf(last(events))).toBe("onboarding_branch");
  });

  // Sabotage: dropping the blocked check from the machine's submit lets the
  // submit reach the fake, and turns this red.
  it("block a screen holding an undrawn element and send no submit of it", () => {
    const events = of("a screen holding an element the client does not draw, its submit refused");
    expect(last(events).blocked).toBe(true);
    expect(last(events).undrawn).toEqual(["branch_map:branch_map"]);
    expect(requests(events).map((r) => r.field)).toEqual(["journey"]);
  });

  it("show a waiting answer for unsupported elements as blocked, and never poll it", () => {
    const events = of("a waiting answer for elements the named sets cannot draw, never polled");
    expect(last(events).status).toBe("waiting");
    expect(last(events).blocked).toBe(true);
    expect(events.some((e) => "scheduled" in e)).toBe(false);
    expect(requests(events)).toHaveLength(1);
  });

  it("name the host's own set after riddler's and draw its element", () => {
    const events = of("a host's own set named and its element drawn");
    expect(requests(events)[0]?.supports).toEqual(["riddler.screens/2", "library.kinds/1"]);
    expect(last(events).blocked).toBe(false);
  });

  // Sabotage: clearing the drawn screen on a transport error, as on any other
  // kind, turns this red.
  it("keep the drawn screen after a submit fails in transit, then submit again", () => {
    const events = of("the drawn screen kept after a submit fails in transit");
    const kept = snapshots(events).find((s) => s.error !== null);
    expect(kept?.status).toBe("screen");
    expect(kept?.error?.kind).toBe("transport");
    expect(kept?.pending).toBe(false);
    expect(screenOf(kept as SnapshotSeen)).toBe("onboarding_branch");
    expect(screenOf(last(events))).toBe("onboarding_integrations");
  });

  it("re-present the drawn screen against a draft, stepping nothing", () => {
    const events = of("a draft re-presenting the drawn screen");
    const draft = requests(events).find((r) => r.variables.includes("draft"));
    expect(draft?.keys).toEqual(["card_type"]);
    const final = last(events);
    expect(final.status).toBe("screen");
    expect(screenOf(final)).toBe("card_choice");
    expect(JSON.stringify(final.answer)).toContain("text:family_notice");
  });

  // Sabotage: not recording the Journey that answered DRAFT_NOT_SUPPORTED
  // sends the second draft, and turns this red.
  it("turn drafts off for a Journey answered DRAFT_NOT_SUPPORTED", () => {
    const events = of("a draft answered DRAFT_NOT_SUPPORTED, and drafts off after it");
    const drafts = requests(events).filter((r) => r.variables.includes("draft"));
    expect(drafts).toHaveLength(1);
    expect(events.filter((e) => "step" in e && e.step === "draft")).toHaveLength(2);
    expect(last(events).status).toBe("screen");
    expect(last(events).error).toBeNull();
  });
});
