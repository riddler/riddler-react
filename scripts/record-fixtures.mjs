// Records the Journey fixtures the suite tests against: whole GraphQL
// responses from the reference embedder's endpoint, statifier_examples, at
// one named commit.
//
//   node scripts/record-fixtures.mjs --url <endpoint> --commit <sha>
//
// `--url` is the embedder's GraphQL endpoint as its dev server serves it
// (`http://127.0.0.1:<port>/api/graphql`), started from a checkout of the
// commit `--commit` names, on a scratch database of its own. `--commit` is
// that commit's full SHA; it is written into the index beside every recorded
// fixture.
//
// The script sends the four documents the built-in transport sends
// (`src/core/graphql-documents.ts`) and nothing else, so what is recorded is
// what this package's own requests are answered. It walks the branch-library
// onboarding as the librarian of the branch the embedder's dev configuration
// names, and patron registration as the patron the embedder mints for a new
// session. The embedder has no sign-in: a session is its whole identity, and
// those two are the library domain's own fixture people. Every value it types
// into a question is taken from the embedder's own fixtures.
//
// What it writes, under test/fixtures/journeys/:
//
//   - one file per recorded answer, holding the response body and nothing
//     else - no header, no cookie;
//   - `fixtures.json`, the index: for every fixture, whether it was recorded
//     or written by hand, the commit a recorded one came from, the operation
//     it answers, the sets of element types the request named and what it
//     shows. Hand-written entries are kept as they are; recorded entries are
//     replaced whole.
//
// Before anything is written, every answer passes the checks in
// `scripts/lib/journey-fixtures.mjs`, with the session cookies, the session
// ids and every value typed into a secret question as the strings no fixture
// may hold. One failure writes nothing.
//
// The session cookies are held in memory only, and the script prints no
// response, no cookie and no variable.
//
// This is development tooling: it is not in the package's `files` list and
// never ships. It imports a TypeScript module, so it runs on a Node that
// strips types (the version `mise.toml` pins does). It writes plain JSON;
// run `mise exec -- pnpm run format` after it, as after any edit, so the
// fixtures are in the formatter's layout the gate checks.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  goBackDocument,
  journeyDocument,
  startJourneyDocument,
  submitJourneyDocument,
} from "../src/core/graphql-documents.ts";
import { fixtureProblems, sessionValue } from "./lib/journey-fixtures.mjs";

const directory = fileURLToPath(new URL("../test/fixtures/journeys/", import.meta.url));
const indexFile = join(directory, "fixtures.json");
const repository = "https://github.com/riddler/statifier_examples";

// The embedder's session cookie and the session keys read out of it.
const sessionCookie = "_statifier_examples_key";

// The sets of element types this package draws, and the library's own set.
const screens2 = ["riddler.screens/2"];
const withKinds = ["riddler.screens/2", "library.kinds/1"];

// The embedder's dev configuration makes every session the librarian of this
// branch (its config/dev.exs, `librarian_of:`).
const branch = { kind: "branch", id: "riverside" };

// Values typed into a secret question. No fixture may hold one.
const pin = "8642";

function fail(message) {
  console.error(`record-fixtures: ${message}`);
  process.exit(1);
}

function options(argv) {
  const found = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i];
    const value = argv[i + 1];
    if (name !== "--url" && name !== "--commit") fail(`unknown argument ${name}`);
    if (value === undefined) fail(`${name} takes a value`);
    found[name.slice(2)] = value;
  }
  if (!found.url) fail("--url names the embedder's GraphQL endpoint");
  if (!/^[0-9a-f]{40}$/.test(found.commit ?? "")) fail("--commit takes a full 40-character SHA");
  return found;
}

/** A visitor of the embedder: one session, its cookie kept here and nowhere else. */
function visitor(url) {
  let cookie;
  return {
    get cookie() {
      return cookie;
    },
    session(key) {
      return cookie === undefined ? undefined : sessionValue(cookie.split("=")[1] ?? "", key);
    },
    async ask(document, variables) {
      const headers = { "content-type": "application/json", accept: "application/json" };
      if (cookie !== undefined) headers.cookie = cookie;
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ query: document, variables }),
      });
      for (const line of response.headers.getSetCookie()) {
        const pair = line.split(";")[0] ?? "";
        if (pair.startsWith(`${sessionCookie}=`)) cookie = pair;
      }
      if (response.status !== 200) fail(`the endpoint answered status ${response.status}`);
      return response.json();
    },
  };
}

const recorded = [];

function record(file, operation, supports, shows, body) {
  if (recorded.some((entry) => entry.file === file)) fail(`${file} is recorded twice`);
  recorded.push({ file, operation, supports, shows, body });
  return body;
}

/** The answer a body carries under its root field, refusing any other shape. */
function answerOf(body, root) {
  const field = body?.data?.[root];
  if (field === null || field === undefined) fail(`${root} answered no data`);
  if (root === "journey") return field;
  if ((field.findings?.length ?? 0) > 0)
    fail(`${root} answered findings where a step was expected`);
  return field.answer;
}

function onScreen(body, root, key) {
  const answer = answerOf(body, root);
  if (answer.__typename !== "JourneyScreen" || answer.screen.key !== key) {
    fail(`${root} answered ${answer.__typename} ${answer.screen?.key ?? ""}, not ${key}`);
  }
  return body;
}

function refused(body, root, code) {
  const error = body?.errors?.[0];
  if (body?.data?.[root] !== null || error?.extensions?.code !== code) {
    fail(`${root} was not answered ${code}`);
  }
  return body;
}

const start = (who, path, scope, supports) =>
  who.ask(startJourneyDocument, { path, scope, supports });
const read = (who, id, supports, draft) =>
  who.ask(journeyDocument, draft === undefined ? { id, supports } : { id, draft, supports });
const submit = (who, journey, screen, outcome, responses, supports = screens2) =>
  who.ask(submitJourneyDocument, { journey, screen, outcome, responses, supports });
const back = (who, journey, screen) =>
  who.ask(goBackDocument, { journey, screen, supports: screens2 });

async function onboarding(librarian) {
  const started = onScreen(
    await start(librarian, "branch_onboarding", branch, screens2),
    "startJourney",
    "onboarding_branch",
  );
  record(
    "onboarding-start.json",
    "startJourney",
    screens2,
    "A start of the branch-library onboarding under a branch scope: its first screen.",
    started,
  );
  const journey = started.data.startJourney.journey;
  const named = { branch_name: "Riverside branch" };

  record(
    "onboarding-integrations.json",
    "submitJourney",
    screens2,
    "The branch named: the onboarding's second screen, where Back is offered.",
    onScreen(
      await submit(librarian, journey, "onboarding_branch", "branch_named", named),
      "submitJourney",
      "onboarding_integrations",
    ),
  );
  record(
    "onboarding-back.json",
    "goBack",
    screens2,
    "A back from the second screen: the first screen again, the branch's name still filled in.",
    onScreen(
      await back(librarian, journey, "onboarding_integrations"),
      "goBack",
      "onboarding_branch",
    ),
  );
  onScreen(
    await submit(librarian, journey, "onboarding_branch", "branch_named", named),
    "submitJourney",
    "onboarding_integrations",
  );

  const picked = {
    integrations: ["bdoc_catalogue_sync", "bdoc_reading_list_import", "bdoc_card_reader_setup"],
  };
  const steps = [
    ["onboarding_integrations", "integrations_chosen", picked, "catalogue_source"],
    [
      "catalogue_source",
      "feed_chosen",
      { catalogue_feed: "union_catalogue" },
      "catalogue_schedule",
    ],
    ["catalogue_schedule", "schedule_chosen", { sync_schedule: "nightly" }, "catalogue_contact"],
    [
      "catalogue_contact",
      "sync_confirmed",
      { sync_contact_email: "desk@example.com" },
      "reading_list_source",
    ],
    [
      "reading_list_source",
      "format_chosen",
      { reading_list_format: "spreadsheet" },
      "reading_list_when",
    ],
    [
      "reading_list_when",
      "term_given",
      { reading_list_term: "Autumn term" },
      "reading_list_titles",
    ],
    [
      "reading_list_titles",
      "import_confirmed",
      { reading_list_holds: "lists_only" },
      "reader_model",
    ],
    ["reader_model", "model_chosen", { reader_kind: "desk_reader" }, "reader_place"],
    ["reader_place", "location_given", { reader_location: "Front desk" }, "reader_test"],
    ["reader_test", "test_reported", { reader_test_result: "card_read" }, "onboarding_finished"],
  ];
  for (const [screen, outcome, responses, next] of steps) {
    record(
      `onboarding-${next.replace(/^onboarding_/, "").replaceAll("_", "-")}.json`,
      "submitJourney",
      screens2,
      `The onboarding's screen ${next}, answered to the submit of ${screen}.`,
      onScreen(await submit(librarian, journey, screen, outcome, responses), "submitJourney", next),
    );
  }

  const finished = await submit(
    librarian,
    journey,
    "onboarding_finished",
    "onboarding_confirmed",
    {},
  );
  if (answerOf(finished, "submitJourney").__typename !== "JourneyDone") {
    fail("the onboarding's last submit did not answer done");
  }
  record(
    "onboarding-done.json",
    "submitJourney",
    screens2,
    "The onboarding's last submit: the Journey is done.",
    finished,
  );
}

async function registration(patron, outsider) {
  const scope = { kind: "patron", id: patron.session("visitor") };
  if (!scope.id) fail("the embedder minted no session id for the patron");

  const started = onScreen(
    await start(patron, "patron_registration", scope, screens2),
    "startJourney",
    "patron_details",
  );
  record(
    "registration-start.json",
    "startJourney",
    screens2,
    "A start of patron registration under the patron's own scope: the details screen.",
    started,
  );
  const journey = started.data.startJourney.journey;

  record(
    "registration-details-screens-2.json",
    "journey",
    screens2,
    "The details screen read naming riddler.screens/2: the titled address group and its row, as a tree.",
    onScreen(await read(patron, journey, screens2), "journey", "patron_details"),
  );
  record(
    "registration-details-no-set.json",
    "journey",
    null,
    "The details screen read naming no set: the group and the row flattened, the group's title first as a heading.",
    onScreen(await read(patron, journey, null), "journey", "patron_details"),
  );

  const details = {
    first_name: "Rosa",
    email: "rosa@example.com",
    city: "Riverbend",
    postal_code: "RB4 2LT",
    age: "34",
    library_pin: pin,
  };
  const refusedSubmit = await submit(patron, journey, "patron_details", "details_submitted", {
    ...details,
    birth_date: "2999-01-01",
  });
  const payload = refusedSubmit?.data?.submitJourney;
  if (payload?.answer !== null || !(payload?.findings?.length > 0)) {
    fail("the future date of birth was not refused with findings");
  }
  record(
    "registration-details-refused.json",
    "submitJourney",
    screens2,
    "A refused submit: a date of birth in the future, answered with the authored check's finding and no answer.",
    refusedSubmit,
  );

  record(
    "registration-card-choice.json",
    "submitJourney",
    screens2,
    "The details taken: the card screen.",
    onScreen(
      await submit(patron, journey, "patron_details", "details_submitted", {
        ...details,
        birth_date: "1991-04-12",
      }),
      "submitJourney",
      "card_choice",
    ),
  );
  record(
    "registration-card-choice-draft.json",
    "journey",
    screens2,
    "A draft read on the card screen choosing the family card: the screen presented again with the family notice, nothing stepped.",
    onScreen(
      await read(patron, journey, screens2, { card_type: "family" }),
      "journey",
      "card_choice",
    ),
  );

  record(
    "refusal-outsider.json",
    "journey",
    screens2,
    "A read of the patron's registration from another visitor's session: the one refusal.",
    refused(await read(outsider, journey, screens2), "journey", "NO_SUCH_JOURNEY"),
  );

  const done = await submit(patron, journey, "card_choice", "registration_submitted", {
    card_type: "standard",
    interests: ["fiction"],
    items_at_once: "5",
    lending_rules: true,
  });
  if (answerOf(done, "submitJourney").__typename !== "JourneyDone") {
    fail("the registration's last submit did not answer done");
  }
  record(
    "registration-done.json",
    "submitJourney",
    screens2,
    "The registration's last submit: the Journey is done.",
    done,
  );
  return scope;
}

async function homeBranch(patron, scope) {
  const started = onScreen(
    await start(patron, "patron_home_branch", scope, withKinds),
    "startJourney",
    "home_branch_patron",
  );
  const journey = started.data.startJourney.journey;
  onScreen(
    await submit(
      patron,
      journey,
      "home_branch_patron",
      "patron_given",
      { first_name: "Rosa", family_name: "Okafor" },
      withKinds,
    ),
    "submitJourney",
    "home_branch_pick",
  );
  record(
    "home-branch-with-set.json",
    "journey",
    withKinds,
    "The branch screen of the home-branch registration read naming the library's own set: its branch picker drawn.",
    onScreen(await read(patron, journey, withKinds), "journey", "home_branch_pick"),
  );
  const without = await read(patron, journey, screens2);
  if (answerOf(without, "journey").__typename !== "JourneyWaiting") {
    fail("the branch screen read without the library's set was not answered waiting");
  }
  record(
    "home-branch-without-set.json",
    "journey",
    screens2,
    "The same screen read without the library's set: waiting, for elements the client does not draw.",
    without,
  );
}

async function main() {
  const { url, commit } = options(process.argv.slice(2));
  const librarian = visitor(url);
  const outsider = visitor(url);

  // The patron's first request is the read of a Journey that does not exist,
  // which also gives the session its cookie and its id.
  record(
    "refusal-missing.json",
    "journey",
    screens2,
    "A read of a Journey that does not exist: the one refusal.",
    refused(
      await read(librarian, "path=patron_registration&execution=no-such-execution", screens2),
      "journey",
      "NO_SUCH_JOURNEY",
    ),
  );
  record(
    "invalid-scope.json",
    "startJourney",
    screens2,
    "A start naming a scope with an empty kind and id: the invalid scope error.",
    refused(
      await start(librarian, "patron_registration", { kind: "", id: "" }, screens2),
      "startJourney",
      "INVALID_JOURNEY_SCOPE",
    ),
  );
  // The outsider's session, minted before it is used, and another visitor's.
  await read(outsider, "path=patron_registration&execution=no-such-execution", screens2);
  const outsiderId = outsider.session("visitor");
  if (!outsiderId || outsiderId === librarian.session("visitor")) {
    fail("the embedder minted no session of its own for the outsider");
  }

  await onboarding(librarian);
  const scope = await registration(librarian, outsider);
  await homeBranch(librarian, scope);

  const forbidden = [
    librarian.cookie,
    outsider.cookie,
    librarian.session("visitor"),
    outsider.session("visitor"),
    pin,
  ].filter((value) => typeof value === "string");
  const problems = recorded.flatMap((entry) =>
    fixtureProblems(entry.body, forbidden).map((problem) => `${entry.file}: ${problem}`),
  );
  if (problems.length > 0) fail(`nothing written:\n${problems.join("\n")}`);

  mkdirSync(directory, { recursive: true });
  let kept = [];
  try {
    kept = JSON.parse(readFileSync(indexFile, "utf8")).fixtures.filter(
      (entry) => entry.source === "hand-written",
    );
  } catch {
    kept = [];
  }
  for (const entry of recorded) {
    writeFileSync(join(directory, entry.file), `${JSON.stringify(entry.body, null, 2)}\n`);
  }
  const index = {
    recordedFrom: { repository, commit },
    fixtures: [
      ...recorded.map(({ file, operation, supports, shows }) => ({
        file,
        source: "recorded",
        commit,
        operation,
        supports,
        shows,
      })),
      ...kept,
    ],
  };
  writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
  console.log(`record-fixtures: ${recorded.length} recorded, ${kept.length} hand-written kept`);
}

await main();
