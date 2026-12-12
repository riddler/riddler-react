# Lay out a row in the DOM

The DOM components are unstyled and the package ships no stylesheet, so a
`row`'s elements stand one after another until your stylesheet sets them
side by side. This guide gives the few lines that do.

## What the markup carries

A `row` is a `div` with the class `riddler-row` and
`data-riddler-element="row"`. It carries `data-riddler-align` and
`data-riddler-justify` where the row has them, and each element inside it
carries `data-riddler-weight` where the document wrote a weight. riddler's
schema gives a row's `align` the values `start`, `center`, `end` and
`stretch`, and its `justify` the values `start`, `center`, `end` and
`space_between`. A weight is a number above zero.

## Add the stylesheet

```css
[data-riddler-element="row"] { display: flex; gap: 1rem; }
[data-riddler-element="row"] > * { flex: 1 1 0; }
[data-riddler-element="row"] > [data-riddler-weight="2"] { flex-grow: 2; }
[data-riddler-element="row"] > [data-riddler-weight="3"] { flex-grow: 3; }
[data-riddler-align="start"] { align-items: flex-start; }
[data-riddler-align="center"] { align-items: center; }
[data-riddler-align="end"] { align-items: flex-end; }
[data-riddler-align="stretch"] { align-items: stretch; }
[data-riddler-justify="start"] { justify-content: flex-start; }
[data-riddler-justify="center"] { justify-content: center; }
[data-riddler-justify="end"] { justify-content: flex-end; }
[data-riddler-justify="space_between"] { justify-content: space-between; }
```

Add a `data-riddler-weight` line for each weight your documents use.

## Result

On the patron registration's name screen, the row holding `given_name` with
weight 1 and `family_name` with weight 2 draws the two questions side by
side, the family name taking twice the width.

A `group` is a `fieldset` with its title as the `legend` when it has one,
and a `div` otherwise, with `data-riddler-style` carrying its style, for
your stylesheet to select on as well. On React Native a `row` lays itself
out, and needs none of this.
