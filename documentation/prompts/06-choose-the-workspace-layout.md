# 06. Choose the workspace layout

Pick the package manager and repository shape with the long-term roadmap in mind, and see where the codebase is heading before it exists.

```text
Looking at the longer-term roadmap and the eventual structure of this application
(<platform pieces, e.g. Workers and Durable Objects>, plus a full <frontend> app),
let's evaluate <package manager> so we can share its cache across worktrees.

Also think about whether this should be a monorepo with <package manager> workspaces,
and what that layout would be.

Use AskUserQuestion for any questions that come up. Then create an artifact that shows
what the codebase might look like a week and a month from now.
```

When this conflicts with a layout another session already recorded, the agent should ask which one wins and write a record that supersedes the other.
