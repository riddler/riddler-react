# Changelog fragments

Changelog entries for unreleased work live here as one file per change, not as
edits to `CHANGELOG.md`. At release the fragments are assembled into a single
version section and deleted.

## Why fragments

Parallel work happens in one worktree per change, so several branches are
usually open at once. If each branch appended to an `## [Unreleased]` block at
the top of `CHANGELOG.md`, every branch would touch the same few lines of the
same file and nearly every request would conflict with every other one. A
fragment is named after its change, so no two branches write the same file.

## When a change needs a fragment

The changelog serves **people who use the package**. Repo history is git's job,
and work tracking is the tracker's. Neither belongs here.

Write a fragment for:

- a public API addition, change, or removal
- a change in observable behavior
- a bug fix a user could have noticed
- anything breaking

Do **not** write a fragment for:

- test harness or fixtures
- documentation or records
- internal refactors with no visible effect
- quality gate, CI, or agent tooling changes

If you are unsure, ask whether someone who only ever uses the public API could
tell the difference. If not, skip it. The change that created this package
takes no fragment: nothing had been released before it.

## Format

One file per change, named for the tracker id of the work it describes
(for example `changelog.d/abc-123.md`). Contents are the Keep a Changelog
section heading followed by the entry:

```markdown
### Added

- A patron-registration form element renders its fields in the order the form declares them.
```

Rules:

- Use only the standard headings: `Added`, `Changed`, `Deprecated`, `Removed`,
  `Fixed`, `Security`.
- One line per change, present tense, describing the effect on the user.
- No nested bullets. Detail belongs in the request and the commit body.
- One file may carry more than one heading if a change genuinely spans them.
- For a breaking change, say what to do about it, not just what broke.

## At release

Assemble the fragments into a new version section in `CHANGELOG.md`, grouped by
heading and ordered `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`,
`Security`. Within one heading, fragments go in fragment-name order and each
fragment's own bullets keep the order they have in their file. Delete the
fragments in the same commit that cuts the release, and tag it.
