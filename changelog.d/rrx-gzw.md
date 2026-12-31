### Changed

- The React Native `image` and `divider` defaults now draw at a visible size in an app that changes nothing: an image takes the size its `size` names (`medium` for none or an unknown one) with its `fit` as the resize mode (`contain` unless it is `cover`), and a divider is a full-width hairline in mid grey; a component passed for either in `components` still replaces it.
