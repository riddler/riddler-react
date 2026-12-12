import { graphqlTransport, Journey } from "@riddler/react/native";

const transport = graphqlTransport({ url: "https://library.example/api/graphql" });

export function BranchOnboarding({ journey }: { journey: string }) {
  return (
    <Journey
      transport={transport}
      journey={journey}
      baseUrl="https://library.example"
      backLabel="Previous"
    />
  );
}
