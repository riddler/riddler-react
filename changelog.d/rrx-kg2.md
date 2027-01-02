### Added

- `useQuestion(handle, element)`, from `@riddler/react` and `@riddler/react/native`, answers a question's `value` and a `setValue` to a host that lays a screen out itself, so such a screen can now submit a `secret_question`. The hook holds what is typed into a secret question and clears it by the same rules as the package's own elements. Until a clear comes, a submit can still send the secret; the Note of 2026-12-31 on the question hook, in ADR-0001, lists when.

### Changed

- A `secret_question` that a React `Activity` hides is sent in a submit made while it is hidden; it was left out before.
- A `secret_question`'s `setValue`, kept after its screen or its component is gone, records nothing; the exception, before React 19.2, is a question removed while a `Suspense` hides it, until React runs the effects of that removal. Another question's still records under its key, as before, until a change of an option that restarts the Journey, and so reaches a later question of that key, a `secret_question` included.
- A `secret_question`'s `setValue` is a new function on each visit to its screen, so list it in an effect's dependencies.
- A custom component that sets a `secret_question`'s value as it mounts now has it sent; it was dropped before. In development under `StrictMode` before React 19.2, a component whose own cleanup empties the value can still have it dropped.
- What is typed into a `secret_question` is cleared as soon as an answer, a draft's included, no longer holds that question, so the visitor types it again if the question returns; it could be kept before.
- What is typed into a `secret_question` is cleared as React removes the question or mounts it again, whatever made that update; before, a submit made from a layout effect of the update, or just after it, could still send it. Before React 19.2, a question removed while a `Suspense` hides it can still send it until React runs the effects of that removal, as it could before.
- Where a submit or a Back is answered with another Journey's screen, or with findings that name another Journey and leave the screen up, what was typed into a `secret_question` is cleared as that answer is taken, and a `setValue` kept from before it records nothing; before, a submit could still send either to that Journey.
- A text question whose host keeps the last screen's handle until the next screen arrives, past a change of `journey` or of an option that restarts the Journey, now shows there what a submit sends: the value the server presents, or, where another Journey's screen has the same key, what the visitor had typed, which can carry to it. Before, it could show the old value while a submit sent the new.
- Where a submit or a Back is answered with another Journey's screen of the same key, a question there that is not secret, and that nothing was entered in, now shows the value that screen presents, which is what a submit sends. Findings that name another Journey and leave the screen up have it show what the screen presents by then too. Before, it went on showing the earlier value while a submit sent the new.
- A `secret_question` still drawn from a handle the host kept is emptied by the next change of `polling`, `sets`, `drafts` or the types drawn; before, it could still show and send what was typed. What is typed into it after that change is not emptied by a later one, and a submit through that handle sends it.
- A response to a question that is not secret, set while an `Activity` hides it, as it mounts or just after, now shows.
- One question drawn twice updates in both places.
- Where a screen draws one key as both a `secret_question` and another question, a value set through either now goes to the first of the two alone, but one set through the `secret_question` never goes to the other.
- A question that changes between a secret and another type no longer carries its value over, and gets another `setValue`; while it is not a `secret_question`, the one it had as a secret records nothing; before, a draft or a submit could send what was set through it.

### Fixed

- What is typed into a `secret_question` is cleared as the Journey leaves the screen, even while a React `Suspense` hides the question; before, a Journey that came back to the screen could show the old value and send it, and a Back answered with another Journey's screen of the same key kept the value, and a submit sent it to that Journey.
- A `secret_question` that an `Activity` hides is cleared after a submit like any other.
- A submit's clear reaches only the screen visit it was made from, so it no longer empties a `secret_question` answered on another screen that submit drew, or in another Journey.
