import { graphqlTransport, type JourneyTransport } from "@riddler/react/core";

export const transport: JourneyTransport = graphqlTransport({
  url: "https://library.example/api/graphql",
});
