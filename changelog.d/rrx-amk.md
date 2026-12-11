### Added

- A Journey re-presents its drawn screen against what the visitor has typed but not sent, when the host turns drafts on with `drafts: true`: the response of every secret question on the screen is left out of the draft, one draft is in flight at a time and the latest wins, a submit or a back is never held behind one and wins over its answer, and a draft that fails shows nothing, a Journey answering `DRAFT_NOT_SUPPORTED` having drafts turned off for the rest of it.
