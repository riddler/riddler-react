# When riddler adds an element type

This package draws the element types riddler presents at the version it was
built against. This page says how a type riddler adds later reaches your
app.

## What this version draws

The element types are generated from riddler's presented-answer schema,
vendored from riddler-ex at the tag `v0.10.0`. That schema enumerates
`heading`, `text`, `image`, `divider`, `link`, `text_question`,
`choice_question`, `boolean_question`, `secret_question`, `button`, `group`
and `row`, and each binding has a default component for every one of them.
The README's [Contract](../../README.md#contract) section names both
vendored tags.

## How a new type arrives

riddler adds the type in a release of its own. This package then:

1. vendors the schema at that release's tag;
2. regenerates the element union from it;
3. adds a default component for the type to each binding;
4. ships them in a release of its own.

## Until then

The type is one your client does not draw, and the fallback applies to it:
the screen it is on is blocked, the notice is shown, every button is
disabled, and Back stays available where the screen offers it (see
[When the client does not know a type](when-the-client-does-not-know-a-type.md)).
