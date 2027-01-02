# Architecture Decision Records

| # | Decision | Status |
|---|---|---|
| [0001](0001-what-the-package-is.md) | @riddler/react draws what riddler presents, in React DOM and React Native over one headless core, and runs no engine on the device | proposed |

## Format

A record is one file, `NNNN-kebab-title.md`, numbered in order. Pick the number
against a freshly fetched remote. It has three sections, in this order:

1. **Context** - what forces the decision: what exists, what is asked, what
   constrains the answer.
2. **Decision** - what is decided, stated so that a reader can tell whether a
   given change obeys it.
3. **Consequences** - what follows: what becomes easy, what becomes hard, what
   the decision leaves open.

A record that states a public signature adds a **TypeScript signatures**
section, giving each exported function, type or component as the package
declares it. A record that states one, or that defines the shape of a data
document, adds a **Worked example** section showing it in use. A record that
does neither, such as a charter, adds neither. Examples use the canonical
teaching domains named in `CLAUDE.md`.

The first line under the title is a Status line: `proposed`, `accepted` or
`superseded`. A record is merged at `proposed` and moves to `accepted` once its
code has shipped in a published version and each claim in it verifies against
the default branch.

A record cites code by anchor - a file and the function, type or heading it
names - together with the commit it was read at, never by line number alone,
because a line number moves with every edit above it and an anchor does not.

A change to a record adds lines and removes none. The measure is the change's
diff against the point where it left the default branch -
`git diff origin/main...HEAD` over a record shows no removed line - so an
amendment or a note is an insertion, and a line that has merged is not rewritten
by a later change. Two removals are consistent with this. The first is a
change's own text: because the measure is the change as a whole, a change may
reword or rewrap lines it added itself before it merges. The second is an
acceptance: moving a record from proposed to accepted replaces the Status line
it moves, and may amend a sentence that the move itself makes false; it changes
nothing else. This covers the numbered records; the index at the top of this
file is not a record.
