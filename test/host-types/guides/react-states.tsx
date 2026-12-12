import { graphqlTransport, useJourney } from "@riddler/react";
import { RegistrationScreen } from "./support-registration-screen";

const transport = graphqlTransport({ url: "/api/graphql" });

export function Registration({ journey }: { journey: string }) {
  const handle = useJourney({ transport, journey });
  switch (handle.status) {
    case "idle":
    case "loading":
      return <p>Loading your registration.</p>;
    case "waiting":
      return <p>Your library card is being prepared.</p>;
    case "done":
      return <p>You are registered. Welcome to the library.</p>;
    case "refused":
      return <p>This registration cannot be opened.</p>;
    case "failed":
      return <p>Something went wrong. Try again in a moment.</p>;
    case "screen":
      return <RegistrationScreen handle={handle} />;
  }
}
