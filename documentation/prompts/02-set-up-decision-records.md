# 02. Set up decision records

Turn what the architecture sketch settled into records that every later session checks before it plans.

```text
Let's set up a few things in this repository:

- A documentation folder with architecture decision records, and instructions so
  agents check those records before they plan or scope new work.
- A tmp folder that Git ignores, so each worktree can hold its own scratch notes and
  checklists.
- The test stack: <end-to-end tool> for end-to-end tests, and <build tool and unit
  test runner> for builds and unit tests, unless they conflict with <platform tooling>.
```

Then, once you've read the result:

```text
Commit the working tree changes with a sensible message.
```
