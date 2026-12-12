import { graphqlTransport, Journey } from "@riddler/react";

const transport = graphqlTransport({ url: "/api/graphql" });

export function BranchRegistration({ journey }: { journey: string }) {
  return (
    <Journey
      transport={transport}
      journey={journey}
      className="patron-form"
      backLabel="Previous"
      progressLabel="Registration progress"
      heldText="Your PIN is set."
      unknownText="Part of this screen needs the library's app."
      baseUrl="https://library.example"
      timeZone="America/Phoenix"
      zoneOffset={() => -420}
    />
  );
}
