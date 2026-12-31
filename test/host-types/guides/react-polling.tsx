import { graphqlTransport, Journey } from "@riddler/react";

const transport = graphqlTransport({ url: "/api/graphql" });

export function CardPrinting({ journey }: { journey: string }) {
  return (
    <Journey transport={transport} journey={journey} polling={{ floorMs: 2000, capMs: 10000 }} />
  );
}
