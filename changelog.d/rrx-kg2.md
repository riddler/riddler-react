### Added

- `useQuestion(handle, element)`, from `@riddler/react` and `@riddler/react/native`, answers a question's `value` and a `setValue` to a host that lays a screen out itself, so such a screen can now submit a `secret_question`. The hook holds what is typed into a secret question, clears it after a submit the transport was called for, and drops it when it unmounts, when another screen or Journey is drawn and when an option that restarts the Journey changes.

### Fixed

- A `secret_question` that a React `Activity` hides is cleared after a submit like any other, and is sent in a submit made while it is hidden.
