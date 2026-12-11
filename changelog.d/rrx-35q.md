### Added

- `JourneyTransport`, the seam the core reaches a server through, with `start`, `read`, `submit`, `back` and an optional `draft`, each handed the sets of element types the client names in `supports`; `JourneyError`, the one error a transport rejects with, by `kind`; `Responses`; and `JourneyStatus`, the seven statuses of a Journey.
