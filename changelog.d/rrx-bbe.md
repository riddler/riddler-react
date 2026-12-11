### Added

- `graphqlTransport({ url, fetch, headers })`, the built-in `JourneyTransport` for riddler_graphql on plain `fetch` with no GraphQL client library: it names `riddler.screens/2` and the host's sets in `supports` on every request, always sends responses and a draft as an object, and rejects with a `JourneyError` of kind `refused`, `invalid_scope`, `draft_not_supported` or `transport` that never carries the request.
- A submit or a back that fails in transit keeps the drawn screen, so the visitor can send it again.
