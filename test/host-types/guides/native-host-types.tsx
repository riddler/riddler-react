import {
  type ElementProps,
  graphqlTransport,
  Journey,
  type RiddlerElement,
} from "@riddler/react/native";
import { Pressable, Text } from "react-native";

declare module "@riddler/react/core" {
  interface HostElements {
    branch_map: { type: "branch_map"; key: string; label: string };
  }
}

type BranchMapElement = { type: "branch_map"; key: string; label: string };
type ButtonElement = Extract<RiddlerElement, { type: "button" }>;

function BranchMap({ element }: ElementProps<BranchMapElement>) {
  return <Text accessibilityRole="image">{element.label}</Text>;
}

function StaffButton({ element, blocked, press }: ElementProps<ButtonElement>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked }}
      disabled={blocked}
      onPress={press}
    >
      <Text>{element.label}</Text>
    </Pressable>
  );
}

const transport = graphqlTransport({ url: "https://library.example/api/graphql" });

export function BranchOnboarding({ journey }: { journey: string }) {
  return (
    <Journey
      transport={transport}
      journey={journey}
      sets={["library.onboarding/1"]}
      components={{ branch_map: BranchMap, button: StaffButton }}
    />
  );
}
