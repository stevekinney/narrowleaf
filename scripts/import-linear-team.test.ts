import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyOperations } from "./import-linear-team.ts";
import {
  destinationId,
  planImport,
  readSnapshot,
} from "./linear-import-plan.ts";
import type { Destination, Operation } from "./linear-import-plan.ts";

const snapshotNames = [
  "post-steel-thread.json",
  "workshop-final-snapshot.json",
];
const teamId = "destination-team";
const projectStatuses = [
  { id: "destination-backlog", name: "Backlog", type: "backlog" },
  { id: "destination-completed", name: "Completed", type: "completed" },
  { id: "destination-planned", name: "Planned", type: "planned" },
  { id: "destination-started", name: "In Progress", type: "started" },
];

function emptyDestination(): Destination {
  return {
    teamId,
    states: [],
    labels: [],
    projectStatuses,
    existingIds: new Set(),
    archivedIds: new Set(),
  };
}

function recordImport(destination: Destination, operation: Operation): void {
  const { id } = operation.input;
  if (operation.name === "workflowStateCreate") {
    const { name, type } = operation.input;
    if (typeof name === "string" && typeof type === "string")
      destination.states.push({ id, name, type });
  } else if (operation.name === "issueLabelCreate") {
    const { name, parentId, isGroup } = operation.input;
    if (typeof name === "string" && typeof isGroup === "boolean") {
      destination.labels.push({
        id,
        name,
        parentId: typeof parentId === "string" ? parentId : null,
        isGroup,
      });
    }
  } else {
    destination.existingIds.add(id);
  }
}

function dependencies(operation: Operation): string[] {
  const ids: string[] = [];
  for (const [key, value] of Object.entries(operation.input)) {
    if (["id", "teamId", "statusId"].includes(key)) continue;
    if (key === "labelIds") ids.push(...(value as string[]));
    if (key.endsWith("Id") && typeof value === "string") ids.push(value);
  }
  return ids;
}

describe.each(snapshotNames)("Import %s", (snapshotName) => {
  const snapshot = readSnapshot(
    readFileSync(
      new URL(`../.linear/${snapshotName}`, import.meta.url),
      "utf8",
    ),
  );
  it("plans every project, milestone, issue and relation with destination IDs in dependency order", () => {
    const operations = planImport(snapshot, emptyDestination());
    const instructions = new Map(
      operations.map((operation, index) => [operation.input.id, index]),
    );
    for (const [name, count] of [
      ["projectCreate", snapshot.projects.length],
      [
        "projectMilestoneCreate",
        snapshot.projects.flatMap((project) => project.milestones).length,
      ],
      ["issueCreate", snapshot.issues.length],
      ["issueRelationCreate", snapshot.relations.length],
    ] as const) {
      expect(
        operations.filter((operation) => operation.name === name),
      ).toHaveLength(count);
    }
    for (const [index, operation] of operations.entries()) {
      for (const reference of dependencies(operation)) {
        expect(instructions.get(reference)).toBeLessThan(index);
      }
      if (operation.name === "projectCreate")
        expect(operation.input.teamIds).toEqual([teamId]);
    }
  });

  it("resumes an interrupted import and plans zero changes once all records exist", async () => {
    const destination = emptyDestination();
    const operations = planImport(snapshot, destination);
    const [first, second] = operations;
    if (!first || !second) throw new Error("Expected import operations.");
    let calls = 0;
    await expect(
      applyOperations(<Result>() => {
        calls += 1;
        if (calls > 1) return Promise.reject(new Error("Connection lost"));
        recordImport(destination, first);
        return Promise.resolve({
          change: { success: true, record: { id: first.input.id } },
        } as Result);
      }, operations),
    ).rejects.toThrow(second.input.id);
    expect(calls).toBe(2);
    const remaining = planImport(snapshot, destination);
    expect(remaining).toEqual(operations.slice(1));
    for (const operation of remaining) recordImport(destination, operation);
    expect(planImport(snapshot, destination)).toEqual([]);
  });

  it("refuses the source team and remaps the same issue differently in different destinations", () => {
    expect(() =>
      planImport(snapshot, {
        ...emptyDestination(),
        teamId: snapshot.sourceTeamId,
      }),
    ).toThrow("other than the source Narrowleaf team");
    expect(destinationId("another-team", "issue")).not.toBe(
      destinationId(teamId, "issue"),
    );
  });
});
