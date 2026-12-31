### Added

- `useQuestion(handle, element)`, from `@riddler/react` and `@riddler/react/native`, answers a question's `value` and a `setValue` to a host that lays a screen out itself, so such a screen can now submit a `secret_question`. The hook holds what is typed into a secret question, clears it after a submit the transport was called for, and drops it when it unmounts, when the Journey leaves the screen, when another Journey is drawn and when an option that restarts the Journey changes.

### Changed

- A `secret_question` that a React `Activity` hides is sent in a submit made while it is hidden. It was left out before.
- A `setValue` kept after its screen or its component is gone no longer writes to a `secret_question`.
- A custom component that sets a `secret_question`'s value as it mounts now has it sent. It was dropped before.
- A question that is not secret now shows a response set while an `Activity` hides it or as it mounts, a question key drawn twice updates in both places, and a question that changes between a secret and another type no longer carries its value over.

### Fixed

- What is typed into a `secret_question` is dropped as the Journey leaves the screen, also while a React `Suspense` or `Activity` hides the question. Before, a Journey that left the screen and came back while a `Suspense` hid the question showed the old value again and sent it.
- A `secret_question` that an `Activity` hides is cleared after a submit like any other.
- A submit's clear reaches only the visit it was made from, so a `secret_question` answered on the screen that submit drew, or in another Journey, keeps its value.
