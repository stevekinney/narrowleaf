# Import Narrowleaf into Linear

Each file is a shareable snapshot of the `NL` team's project and issue tracker, including project and issue text, workflow states, labels, milestones, sub-issues, and relationships between Narrowleaf issues.

| Snapshot                                       | Issues | Projects | Milestones | Issue relationships |
| ---------------------------------------------- | -----: | -------: | ---------: | ------------------: |
| [Post-steel thread](post-steel-thread.json)    |     88 |       12 |         27 |                 118 |
| [Workshop final](workshop-final-snapshot.json) |     93 |       12 |         27 |                 124 |

## Run the import

Use Bun and create an empty destination team with its own issue workflow. Create a personal API key in the destination workspace with read and write access and permission to manage the destination team's workflow. Set `LINEAR_API_KEY` in your shell. [Linear API authentication](https://linear.app/developers/graphql)

From the repository root, run the command for the snapshot you want. The script asks for the destination team's key or UUID, shows the workspace, team, and counts, and asks for confirmation.

```sh
bun run import:issues .linear/post-steel-thread.json
bun run import:issues .linear/workshop-final-snapshot.json
```

You can preview and apply a snapshot without prompts. Replace `DEMO` with the destination team key.

```sh
bun run import:issues .linear/workshop-final-snapshot.json --team DEMO
bun run import:issues .linear/workshop-final-snapshot.json --team DEMO --apply
```

To resume an interrupted import, rerun it with the same snapshot and destination. The importer skips records it already created. Use separate empty teams to compare the two snapshots, since importing a second snapshot into the same team leaves previously imported issues and projects as they are. The importer reuses matching workflow states and labels. Project statuses use an exact name and category match when available, then the first destination status in the same category. Linear assigns the destination issue numbers.

The exports omit people, assignments, comments, activity history, attachments, trashed records, and workspace-level configuration. Source-workspace links and private asset URLs were removed. Linear manages the reserved Duplicate status in the destination workflow.
