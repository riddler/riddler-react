### Added

- `@riddler/react` draws every element type riddler presents with an unstyled default component, exported as `defaultComponents`; each draws plain HTML with a `riddler-` class and `data-riddler-*` attributes, and no stylesheet ships.
- The `Journey` component lays out a screen: its title, its progress, the findings beside the elements they name and the rest above the screen, the notice and disabled buttons of a blocked screen, and Back where the screen offers it, Back staying enabled on a blocked screen.
- `Journey` takes `className`, `unknownText`, `backLabel`, `progressLabel` and `heldText`, each replacing a class or a default text.
- An image or a link whose URL is host-relative is drawn resolved against the `baseUrl` option, which must be an `https:` URL; an image is otherwise drawn only from an `https:` or `data:` URL, and a link only to an `https:` URL.
- A datetime question sends the wall time picked with the device zone's offset, or with the offset a host's `zoneOffset` answers for its `timeZone`.

### Changed

- `ComponentMap` is typed per element type: each of riddler's types, and each type a host adds to `HostElements`, takes a function, `memo` or class component written for its own element and refuses one written for another type's. A `ComponentMap` literal naming a type that neither riddler's types nor `HostElements` hold does not compile, and one that leaves a type `undefined` does not compile under `exactOptionalPropertyTypes`; at run time the registry draws a component under any type a host passes.
