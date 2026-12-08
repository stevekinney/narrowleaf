# 01. Sketch the architecture

Start from the decisions you've already made and ask for a picture of the moving pieces before any code exists.

## Sketch the smallest slice

```text
Let's start thinking about the architecture for <project>, a <one-line description>.
Pull in <reference material: PDFs, docs, links> for the domain.

Some decisions are already made: we're using <framework and router>, deploying to
<platform>, and styling with <CSS and component libraries>. Keep the platform's
constraints in mind as you go. Eventually we'll build a steel thread, which we'll
discuss later.

Create an artifact that helps me see the moving pieces in the stack for the smallest
version: people can sign in, save <the core record>, have it persist, and only ever
see their own data. Show the full authorization piece, the data model and the open
decisions.
```

## Review it with comments

Leave short comments on the artifact where something looks heavy or undecided, then send them to the agent. For example:

```text
Do we really need <library> here? Does it add much value for this application?
```

```text
Let's start with <sign-in method> until it hurts, but design the system so we can
switch to <other provider> or another one without much work.
```

```text
Let's go with <option> for <open decision>.
```

## Add the constraints that shape the design

```text
More things the architecture has to account for:

- In local development I don't want to go through a full sign-in flow. Adopt a
  development user automatically, but keep the data multi-user, with the same
  authorization, so one person can never change another person's data.
- I'll run several worktrees at once. Each needs its own data, so one worktree
  changing its database never affects another's test suite.
- Later I'll want <future capability, e.g. a remote MCP server people sign in to with
  OAuth>. Keep that in mind now.
```
