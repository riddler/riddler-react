import { graphqlTransport } from "@riddler/react";
import { currentSession } from "./support-session";

export const transport = graphqlTransport({
  url: "/api/graphql",
  headers: () => ({ "x-library-session": currentSession() }),
});
