### Added

- A waiting Journey is read again after the server's `retryAfterMs`, held to at least 1000 ms and at most 30000 ms, or after 3000 ms where the hint is null, one read at a time; polling stops on a screen, done, a refusal or when nothing subscribes, and a binding can pause it while the page or the app is in the background and resume it with one read at once.
- A waiting answer whose `reason` is `unsupported_elements` is never polled and is shown blocked, with the notice a blocked screen carries.
- A read of a waiting Journey that fails in transit, a poll or the host's own, keeps the waiting answer and polls again on its hint.
