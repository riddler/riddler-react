import { graphqlTransport, Journey } from "@riddler/react";

const transport = graphqlTransport({ url: "/api/graphql" });

export function PatronRegistration() {
  return (
    <Journey
      transport={transport}
      start={{ path: "patron_registration", scope: { kind: "branch", id: "central" } }}
    />
  );
}

export function ResumedRegistration({ journey }: { journey: string }) {
  return <Journey transport={transport} journey={journey} />;
}
