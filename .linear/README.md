# Import Narrowleaf into Linear

The [Narrowleaf snapshot](narrowleaf.json) was exported from the `NL` team on December 9, 2026. It includes 88 issues, 12 projects, 27 milestones, seven workflow states, nine labels, and 118 issue relationships. It is a snapshot of the project and issue tracker with issue and project text, sub-issues, and dependencies between Narrowleaf issues.

## Run the import

Use Bun and create an empty destination team with its own issue workflow. Create a personal API key in the destination workspace with read and write access and permission to manage the destination team's workflow. Set `LINEAR_API_KEY` in your shell. [Linear API authentication](https://linear.app/developers/graphql)

Run this from the repository root. The script asks for the destination team's key or UUID, shows the workspace, team, and counts, and asks for confirmation.

```sh
bun run import:issues .linear/narrowleaf.json
```

You can preview and apply the same plan without prompts. Replace `DEMO` with the destination team key.

```sh
bun run import:issues .linear/narrowleaf.json --team DEMO
bun run import:issues .linear/narrowleaf.json --team DEMO --apply
```

If the import stops partway, rerun it with the same snapshot and destination. The importer uses stable IDs within each destination team and skips records it already created. It reuses matching workflow states and labels. Project statuses use an exact name and category match when available, then the first destination status in the same category. Linear assigns the destination issue numbers.

The export omits people, assignments, comments, activity history, attachments, trashed records, and workspace-level configuration. Source-workspace links and private asset URLs were removed. The snapshot includes Linear's reserved Duplicate workflow state for reference. Linear manages that state in the destination workflow.
