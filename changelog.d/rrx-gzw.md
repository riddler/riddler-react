### Changed

- The React Native `image` and `divider` defaults now set a size of their own: an image takes the size its `size` names (`medium` for none or an unknown one) with its `fit` as the resize mode (`contain` unless it is `cover`), and a divider is a full-width hairline in mid grey. In a `row`, give either a `weight`, and a `group` that holds either one too. An image that already had a `weight` in a row now takes its `size`'s height in place of the row's. A component passed for either in `components` still replaces it.
