# An older React Native

`@riddler/react/native` is reached through the `exports` field of the
package's `package.json`, and through nothing else: the package has no
`react-native` field and no `native` entry outside its `exports`. The
package's peer range for `react-native` is 0.79 or later.

This package offers nothing for a React Native older than 0.79: no deep
import path, no `react-native` field and no other entry point. If your app
is on an older version, upgrade it to 0.79 or later to use
`@riddler/react/native`.
