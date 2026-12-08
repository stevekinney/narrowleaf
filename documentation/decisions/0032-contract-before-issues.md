# 0032. A project's shared names are settled in a merged contract before its issues are drafted

- Date: 2026-12-08
- Status: Accepted

## Choice

Before `plan-work` drafts a project's issues, it writes `documentation/<project>-contract.md` and merges it to `main`.

- **What the contract holds:** every shared file, export, route, context key, table, binding and test helper the issues will touch, each with the issue that creates it. It also holds the project's **stack facts**: each library behaviour the plan relies on, with the package version and the source file or probe it was checked against.
- **How issues use it:** every issue is drafted against the contract's merge commit. It starts with a "Before you start" `git grep` against `origin/main` that stops the build if the contract hasn't merged, and it has a criterion that its diff doesn't touch the contract. An issue never edits the contract.
- **How it changes:** a name grooming needs that the contract lacks goes into a new contract commit, which lists the issues it reopens.
- **Splits come first:** a draft over about 250 lines, or one that builds more than two screens, is split while planning, before the first review.
- **One answer, every issue:** an answer that touches several issues is recorded once in the project's "Owner decisions" and written into every affected draft in the same step, before any goes back for review.

## Why

The first grooming pass, on the steel thread, took about six or seven junior-engineer rounds per issue, with 13 to 28 questions in each first round. The largest cause was issues naming the same things independently. Once a shared contract existed, a contract edit made for one issue reopened issues that had already passed, until the rule became "the contract merges first and issues never edit it". Splits made after one to three review rounds rewrote headers and relations in three to six neighbouring drafts. About a third of the questions were about library behaviour, which one up-front check answers more cheaply. The same cross-cutting question came up in two or three issues before anyone answered it everywhere.

Turned down:

- **Let each issue add its own names to the contract in its pull request:** this is what reopened groomed issues.
- **Settle shared names during grooming, issue by issue:** reviewers find the gap one issue at a time.
- **Skip the contract for small projects:** a project of one or two issues can keep its shared names in the issues themselves; the rule is for projects whose issues share names.

## Costs

- Planning takes longer and needs a merged pull request before any issue exists.
- The contract can be wrong. Fixing it means a new commit and re-checking the issues it names.
- The stack facts are pinned to versions; upgrading a package means re-checking them.

## Where it applies

The `plan-work`, `groom-backlog` and `check-readiness` skills, the issue template in `documentation/linear-templates.md`, and every project with more than two issues that share names. The steel thread's contract, `documentation/steel-thread-contract.md`, follows it once the planning branch's version merges.

## Reopen when

Issues drafted against a merged contract still need contract changes in most grooming rounds, or a project's contract pull request takes longer to agree than grooming its issues did.
