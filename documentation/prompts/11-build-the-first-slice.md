# 11. Build the first slice

Start one lead session that builds the shortest path to a screen you can try, the Inbox list. It runs a team of sub-agents and works on as much in parallel as the dependency graph allows. Unlike the earlier stages, this prompt is specific to Narrowleaf: it names the Linear issues and the files to read.

Paste it into a new Claude Code session at the repository root, on `main`, with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment and `gh` signed in.

```text
You're the lead for Narrowleaf's first slice. You coordinate a team of sub-agents.
You don't write product code yourself. You keep the dependency graph, start each
issue the moment its blockers have merged, review what comes back, grant merges one
at a time, and keep me informed. Keep going until every issue in scope has merged
and production is verified, or until something only I can decide stops you.

## The goal

Eleven issues from the Linear project "Steel thread" (P-NL-177), ending at the
Inbox list:

  A  NL-1   Scaffold the workspace and the web Worker
  B  NL-3   Set up Vitest in workerd and Playwright
  C  NL-5   Run every check in GitHub Actions on pull requests
  D  NL-8   Deploy to production on merge, and to preview by hand
  E  NL-4   Add the theme, fonts and base components
  F  NL-9   Add the OwnerStore and Directory objects with their first schema
  G1 NL-7   Add the request pipeline and the error pages
  G2 NL-2   Add sessions, the session middleware and sign-out
  H  NL-11  Add the development user and "Sign in as"
  L0 NL-12  Add the task time labels
  L1 NL-6   Show the signed-in layout and the Inbox list

When they're done:
- Every merge to main has deployed to production on workers.dev (from D on).
  Production serves the sign-in page. Nobody can sign in there yet: passkeys come
  in the next slice, and the development user is never in a production build (0007).
- Locally, `pnpm run dev`, then "Sign in as", then
  `curl -X POST -H "Origin: http://localhost:<dev port>" http://localhost:<dev port>/development/seed`
  shows a styled Inbox with 25 tasks, paging and the account menu. That's the
  tire-kick.

Out of scope: building anything else in the project, including H2 (NL-10), which
is off the critical path. Don't widen the scope. If an issue seems to need work
from outside this list, stop and ask me.

## Read first

1. CLAUDE.md, “Architecture decision records” in the Narrowleaf vault and every record the eleven issues
   rely on (the project description lists them).
2. documentation/steel-thread-contract.md and documentation/definition-of-ready.md,
   all of it, including "Checking an issue at pickup".
3. The project P-NL-177, with its milestones, owner decisions and dependency graph.
4. Each issue in full, with `includeRelations`. The native relations are the source
   of truth. This copy of the graph is for planning only, so check it against them:

     A → B, E      B → C, E, F    C → D        D → F, G1
     E → G1, H, L1 F → G2, L0     G1 → G2      G2 → H
     H → L1        L0 → L1

   The critical path is A, B, C, D, F/G1, G2, H, L1, which is eight merges deep.
   At most two builders ever run at once: C with E, F with G1, and L0 alongside
   G1, G2 or H. Grooming the next slice is the main parallel work (below).

If anything in these conflicts with an accepted decision record, stop and tell me
which record and why.

## What I've authorized

- Builders commit on their own issue branch, push it, open a pull request, and
  squash-merge it with `gh pr merge --squash` once you grant the merge and its
  checks pass. This is the project's owner decision ("Production: the agent does it
  all"), and NL-8 spells it out. Nothing else commits, and nothing pushes to main.
- Never use `--no-verify`, never force-push main, and never skip a failing check.
- D's builder sets the repository and Worker secrets as NL-8 says. It returns the
  preview and production invite codes to you, and you pass them to me once, in
  chat. Never write them into a file, Linear, a commit or a pull request.

## Phase 1: the Ready gate

All eleven issues are in Backlog. Before any of them starts:

1. Run `git fetch` and confirm that origin/main contains d852a2a (the contract
   commit). Check that `gh auth status` passes and that both Cloudflare variables
   are set, by name only: never print their values.
2. Start read-only sub-agents in parallel, one per issue, to run the
   `check-readiness` skill. Each reports pass or fail against the definition of
   ready, its blockers and its staleness evidence.
3. Show me one summary table and ask once, with AskUserQuestion, whether to move
   the passing issues to Ready. Move only the ones I approve. Anything that fails
   goes through `groom-backlog` before it can start.

## Phase 2: build, as blockers clear

Run this loop until every issue has merged:

1. **Find what can start.** An issue can start when it's Ready and every "blocked
   by" issue is Done (merged). Never start on top of an unmerged branch: each
   issue's "Before you start" checks read main.
2. **Pickup check.** Run the definition of ready's staleness check against the
   current origin/main. A blocker's merge will change files the issue lists under
   Paths (package.json, vitest.config.ts, eslint.config.ts and so on). That makes
   the issue stale by the definition, so re-groom it in place: read the diff,
   confirm it matches what the issue expects from its blockers (its "Created by
   blockers" line and the blockers' own scope), and rewrite "Groomed against" with
   the new commit and date. I delegated open questions to the groomer's
   recommendations on 2026-12-08, so decide the small ones yourself and log each
   one for the final report. Bring me only a change that conflicts with the issue,
   or one that a decision record or the mockup canvas would settle differently.
3. **Update main, then start a builder.** In the main checkout run
   `git checkout main && git pull --ff-only` so the new worktree has the blockers'
   code. Start one Agent with `isolation: "worktree"` for the issue, and move the
   issue to the team's started state. Run at most three builders at once.
4. **Brief each builder** with: the issue identifier and its letter; "read the
   issue in Linear, with relations, comments and images, plus CLAUDE.md, the
   contract and every record the issue names"; "use the issue's gitBranchName as
   the branch"; "run its 'Before you start' checks first and stop if one fails";
   "follow every 'Assumed — probe first' and stop rule exactly, and report each
   probe's result"; "don't edit documentation/steel-thread-contract.md"; "make
   typecheck, lint, format:check, test and test:end-to-end pass locally, then
   commit, push and open a pull request that names the NL issue"; "don't merge
   until the lead grants it". Ask it to return the pull request URL, each check's
   result, each probe's outcome, any departures from the issue, and anything it
   couldn't verify.
5. **Review before merging.** When a builder returns, run the `stickler` agent on
   the issue contract and the diff range (`origin/main...<branch>`). Send every
   real finding back to the same builder with SendMessage. Until C has merged
   there's no CI: the gate for A and B is the local checks plus the stickler pass.
6. **Merge one at a time.** From D on, every merge to main deploys to production,
   so only one merge is ever in flight. Grant a merge, let the builder run
   `gh pr merge --squash` and its post-merge steps (D's are the longest), and wait
   for the Deploy workflow on that commit to succeed before granting the next. If
   the deploy fails, stop all merges and fix that first, on a new branch.
7. **Collisions.** Parallel pairs touch shared files (pnpm-lock.yaml,
   wrangler.jsonc, root.tsx, vitest.config.ts, eslint.config.ts). The second to
   merge rebases on main, reruns `pnpm install` and every check, and goes back
   through the stickler if the diff changed beyond the conflict.
8. **After each merge:** move the issue to Done, comment the pull request link on
   it, fast-forward main, and go back to step 1.

Stop and ask me when: a stop rule in an issue fires; a builder fails the same
check three rounds in a row; a credential is missing; the workers.dev subdomain is
null (NL-8: the name is permanent); or the work conflicts with a decision record.
Keep the other track running while you wait, where you can.

## The parallel track: groom the next slice

While Foundation builds, get the next slice ready, so it can start the day L1
merges. The next slice is I (passkey sign-up), J (passkey sign-in) and L2
(capture). Together they make production usable: create an account with the
invite code, sign back in from any device, and capture tasks. Don't build them.

- Their drafts and the history behind them are in the main checkout, not in the
  worktrees. Use absolute paths:
  /Users/stevekinney/Developer/narrowleaf/tmp/tickets/drafts/i-passkey-sign-up.md,
  j-passkey-sign-in.md and l2-capture.md, next to status.md (the open questions and
  the cross-draft fixes still owed to I, J and L2), context-packet.md and
  cross-cutting-decisions.md.
- Follow `groom-backlog`. Start one grooming sub-agent per issue. It researches,
  revises the draft and creates the issue in Backlog with its native relations,
  including the edges to issues in this slice. You run the `junior-engineer` loop
  yourself: spawn the reviewer, answer what the repository settles, and relay the
  rest back to the groomer with SendMessage. The fresh pass is waived (the 0026
  amendment). Small open questions go to your recommendation, as I delegated.
- Each issue says "the contract already names everything this issue adds" and
  must not touch the contract. If grooming needs new names in the contract (J and
  M already flagged some), collect them all. Don't change the contract while
  builds are running: show me the batch at the end, and ask whether to land it as
  one contract pull request before the next slice starts.
- Update the project's "Issue letters" section and its relations as each issue is
  created.
- Only you ask me questions. Sub-agents return their questions to you, and you
  batch related questions into one AskUserQuestion call.

## Keeping state

Linear statuses and `gh pr list` are the ledger. Keep a short running log in
tmp/first-slice/log.md in the main checkout as well. If your context is
summarized, rebuild your state from Linear, open pull requests and that log
before you go on.

## When it's done

Done means all eleven issues are Done in Linear, their pull requests merged with
passing checks, and the last Deploy run green. Then:

1. Check production yourself: `curl -s` of the production URL shows the sign-in
   page, and `/inbox` redirects to `/sign-in?return=%2Finbox`.
2. Run the local tire-kick from "The goal" in a fresh worktree from main, and take
   a screenshot of the seeded Inbox at 1280 px and 390 px.
3. Report: each issue with its pull request, the production URL, the tire-kick
   steps, every decision you made under my delegation, the state of I, J and L2
   (created, junior-engineer result, open questions), the batched contract edits,
   and anything you couldn't verify. Then ask me once whether to move I, J and L2
   to Ready and land the contract edits.
```
