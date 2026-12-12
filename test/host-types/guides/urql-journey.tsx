import { Journey } from "@riddler/react";
import { client } from "./support-urql-client";
import { urqlTransport } from "./urql-transport";

const transport = urqlTransport(client);

export function PatronRegistration() {
  return (
    <Journey
      transport={transport}
      start={{ path: "patron_registration", scope: { kind: "branch", id: "central" } }}
    />
  );
}
