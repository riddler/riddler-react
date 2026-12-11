### Added

- A screen holding an element of a type the client does not draw, at any depth of a `group` or a `row`, is blocked: its submit is refused before the transport is called, and Back stays available where `moves.back` is true.
- Every answer passes hand-written guards on the envelope and on each element's `type` before it is drawn; one that fails them puts the Journey in `failed` with a `JourneyError` of kind `transport`, and nothing is thrown into the host.
