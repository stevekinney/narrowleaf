// Shaped like Linear's get_issue answers for NL-84 and its blocker NL-83, shortened.
export const issue84 = {
  id: "NL-84",
  title: "Connect the Local pane to checkout-scoped controls",
  description:
    "## Agent handoff\n\nCall the Q1 CLI.\n\n## Acceptance criteria\n\n" +
    "- [ ] The pane shows Starting only for an owned running task.\n" +
    "- [x] Open app points to the verified URL.\n" +
    "- [ ] Logs and stop resolve only the session’s task.\n\n" +
    "## Verification and demonstration\n\nRun the plugin tests.\n\n" +
    "## Groomed against\n\nPending grooming.\n\nCreated by blockers: C1.",
  url: "https://linear.app/lost-gradient/issue/NL-84/connect-the-local-pane",
  gitBranchName: "nl-84",
  updatedAt: "2026-12-09T15:45:22.341Z",
  status: "Backlog",
  statusType: "backlog",
  relations: {
    blocks: [{ id: "NL-88", title: "Explain current evidence on demand" }],
    blockedBy: [
      { id: "NL-83", title: "Draw the above-prompt band and Details pane" },
    ],
  },
};

export const issue83 = {
  id: "NL-83",
  title: "Draw the above-prompt band and Details pane",
  description:
    "## Acceptance criteria\n\n- [ ] A fixture status opens the matching pane.\n",
  url: "https://linear.app/lost-gradient/issue/NL-83/draw-the-band",
  gitBranchName: "nl-83",
  updatedAt: "2026-12-09T15:45:20.370Z",
  status: "In Progress",
  statusType: "started",
  relations: { blocks: [], blockedBy: [] },
};

export const groomedIssue = {
  ...issue83,
  id: "NL-90",
  gitBranchName: "nl-90",
  description:
    "## Acceptance criteria\n\n- [x] Done thing.\n\n## Groomed against\n\nGroomed 2026-12-01 against 6139a9d.\n",
  updatedAt: "2026-12-09T10:00:00.000Z",
};

export function mcpAnswer(body: unknown, isError = false) {
  return {
    value: {
      content: [
        {
          type: "text",
          text: typeof body === "string" ? body : JSON.stringify(body),
        },
      ],
      isError,
    },
  };
}
