# 03. Write the steel thread

Have the agent that holds the architecture write the prompt for the first version. That prompt then starts the mockups and, later, the build.

## Ask for it

```text
Give me a prompt that summarizes the steel thread version of this application and the
features it has. It should be the very first version we can take all the way to
production.
```

## What the steel thread prompt should hold

The prompt that came back had this shape. Use it to check the agent's version, or fill it in yourself.

```text
# Build the <project> steel thread: the first version, all the way to production

<Project> is <one-line description>. The steel thread is the thinnest version that
touches every layer, from <sign-in> to <storage> to a production deploy. Each layer is
real and minimal. Later features widen this path; they don't replace it.

Before planning, read <decision record index> and every record it lists. The plan
must name the records it relies on. If anything below conflicts with a record, stop
and say so.

## Confirm before scaffolding
- <Each choice that isn't settled yet: show me the option and get my OK, then record
  it as a decision.>

## What a person can do
1. <Create an account>
2. <Sign in and sign out>
3. <The one core action, e.g. capture a task>
4. <See their data after a reload>
5. <The second core action, e.g. mark it done, and where it goes>
6. <What happens when signed out>
Nothing else: <the features this version deliberately leaves out>.

## How it's built
- <One line per decision record: the choice and the record number.>
- <The authorization rule, stated so it can be tested.>

## Local development and worktrees
- <Development user, per-worktree ports and data, seed and reset scripts.>

## Environments and production
- <Environments, where production deploys, what CI runs, which secrets I add myself.>

## Tests that prove the thread
- Unit: <the storage operations, the middleware cases, migrations, guards>.
- End to end: <the main journey>, <the isolation check between two people>,
  <real sign-in>.
- Prove the isolation test can fail: break the check on purpose, confirm the test
  fails, report it, then revert.

## Done means
- The checks pass locally and in CI.
- It's deployed, and I can <do the main journey> at the live URL.
- A second account can't see the first account's data.
- New decision records exist for anything chosen along the way.
- Report the live URL, the CI run, the commits, and anything you couldn't verify.
```
