// Pausing a waiting Journey's polls while the app is in the background
// (ADR-0001, Decision 14), for the React Native binding.

import { AppState } from "react-native";

/**
 * Calls `pause` while the app is in the background or inactive and `resume`
 * when it is active again, at once for the state the app is in and then on
 * every change; answers the function that stops watching. A state React
 * Native reports as unknown changes nothing.
 */
export function watchAppState(pause: () => void, resume: () => void): () => void {
  const update = (state: string | null | undefined): void => {
    if (state === "active") resume();
    else if (state === "background" || state === "inactive") pause();
  };
  update(AppState.currentState);
  const subscription = AppState.addEventListener("change", update);
  return () => subscription.remove();
}
