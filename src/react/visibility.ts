// Pausing a waiting Journey's polls while the page is hidden (ADR-0001,
// Decision 14), for the React DOM binding.
//
// The document is read when the watch starts, not when this module loads, so
// the binding imports cleanly where there is no document at all, as in a
// server render, and simply watches nothing there.

/** The part of the document the watch reads. */
interface VisibilityDocument {
  readonly visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

/**
 * Calls `pause` while the page is hidden and `resume` when it is shown
 * again, at once for the state the page is in and then on every change;
 * answers the function that stops watching, or nothing where there is no
 * document to watch.
 */
export function watchVisibility(pause: () => void, resume: () => void): (() => void) | undefined {
  const doc = (globalThis as { document?: Partial<VisibilityDocument> }).document;
  if (
    doc === undefined ||
    typeof doc.addEventListener !== "function" ||
    typeof doc.removeEventListener !== "function"
  ) {
    return undefined;
  }
  const watched = doc as VisibilityDocument;
  const update = (): void => {
    if (watched.visibilityState === "hidden") pause();
    else resume();
  };
  update();
  watched.addEventListener("visibilitychange", update);
  return () => watched.removeEventListener("visibilitychange", update);
}
