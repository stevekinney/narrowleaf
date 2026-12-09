import { createHash } from "node:crypto";

type Identified = { id: string };
type Status = { name: string; type: string };
type WorkflowState = Identified & Status;
type SourceState = WorkflowState & {
  color: string;
  description: string | null;
  position: number;
};
type Label = Identified & {
  name: string;
  parentId: string | null;
  isGroup: boolean;
};
type SourceLabel = Label & {
  color: string;
  description: string | null;
  groupType: string | null;
  retiredAt: string | null;
};
type Milestone = Identified & {
  name: string;
  description: string | null;
  sortOrder: number;
  targetDate: string | null;
};
type SourceProject = Identified & {
  name: string;
  description: string;
  content: string | null;
  color: string | null;
  icon: string | null;
  priority: number;
  sortOrder: number;
  startDate: string | null;
  startDateResolution: string | null;
  targetDate: string | null;
  targetDateResolution: string | null;
  archivedAt: string | null;
  status: Status;
  milestones: Milestone[];
};
type SourceIssue = Identified & {
  identifier: string;
  title: string;
  description: string | null;
  priority: number;
  estimate: number | null;
  createdAt: string;
  completedAt: string | null;
  archivedAt: string | null;
  dueDate: string | null;
  sortOrder: number;
  subIssueSortOrder: number | null;
  labelIds: string[];
  stateId: string;
  parentId: string | null;
  projectId: string | null;
  projectMilestoneId: string | null;
};
type Relation = Identified & {
  issueId: string;
  relatedIssueId: string;
  type: string;
};
export type Snapshot = {
  version: 1;
  sourceTeamId: string;
  team: { name: string; key: string; issueEstimationType: string };
  states: SourceState[];
  labels: SourceLabel[];
  projects: SourceProject[];
  issues: SourceIssue[];
  relations: Relation[];
};
export type Destination = {
  teamId: string;
  states: WorkflowState[];
  labels: Label[];
  projectStatuses: WorkflowState[];
  existingIds: Set<string>;
  archivedIds: Set<string>;
};

type CreateOperation =
  | "workflowStateCreate"
  | "issueLabelCreate"
  | "projectCreate"
  | "projectMilestoneCreate"
  | "issueCreate"
  | "issueRelationCreate";
export type Operation =
  | { name: CreateOperation; input: Identified & Record<string, unknown> }
  | { name: "issueArchive" | "projectArchive"; input: Identified };

export function readSnapshot(contents: string): Snapshot {
  const snapshot = JSON.parse(contents) as Snapshot | null;
  if (
    snapshot?.version !== 1 ||
    snapshot.team.key !== "NL" ||
    !snapshot.sourceTeamId
  ) {
    throw new Error("Expected a version 1 Narrowleaf snapshot.");
  }
  for (const records of [
    snapshot.states,
    snapshot.labels,
    snapshot.projects,
    snapshot.issues,
    snapshot.relations,
  ]) {
    if (
      !Array.isArray(records) ||
      records.some((record) => typeof record.id !== "string")
    ) {
      throw new Error(
        "The Narrowleaf snapshot has a missing or invalid collection.",
      );
    }
    if (new Set(records.map((record) => record.id)).size !== records.length) {
      throw new Error("The Narrowleaf snapshot contains a repeated ID.");
    }
  }
  return snapshot;
}

export function destinationId(teamId: string, sourceId: string): string {
  const digest = createHash("sha256")
    .update(`narrowleaf-linear-import:${teamId}:${sourceId}`)
    .digest("hex");
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function parentsFirst<
  RecordType extends Identified & { parentId: string | null },
>(records: RecordType[]): RecordType[] {
  const pending = new Map(records.map((record) => [record.id, record]));
  const ordered: RecordType[] = [];
  while (pending.size > 0) {
    const before = pending.size;
    for (const record of pending.values()) {
      if (record.parentId !== null && pending.has(record.parentId)) continue;
      ordered.push(record);
      pending.delete(record.id);
    }
    if (pending.size === before)
      throw new Error("The snapshot contains a circular parent relationship.");
  }
  return ordered;
}

function mappedId(ids: Map<string, string>, sourceId: string): string {
  const id = ids.get(sourceId);
  if (id === undefined)
    throw new Error(`Could not resolve snapshot reference ${sourceId}.`);
  return id;
}

function optionalId(
  ids: Map<string, string>,
  sourceId: string | null,
): string | undefined {
  return sourceId === null ? undefined : mappedId(ids, sourceId);
}

function planStates(
  snapshot: Snapshot,
  destination: Destination,
  operations: Operation[],
) {
  const ids = new Map<string, string>();
  for (const state of snapshot.states) {
    const match = destination.states.find(
      (candidate) => candidate.name === state.name,
    );
    if (match && match.type !== state.type) {
      throw new Error(
        `Destination issue status "${state.name}" has type "${match.type}", expected "${state.type}".`,
      );
    }
    if (match) {
      ids.set(state.id, match.id);
    } else if (state.type !== "duplicate" && state.type !== "triage") {
      const id = destinationId(destination.teamId, state.id);
      ids.set(state.id, id);
      operations.push({
        name: "workflowStateCreate",
        input: {
          id,
          teamId: destination.teamId,
          name: state.name,
          type: state.type,
          color: state.color,
          description: state.description ?? undefined,
          position: state.position,
        },
      });
    }
  }
  return ids;
}

function planLabels(
  snapshot: Snapshot,
  destination: Destination,
  operations: Operation[],
) {
  const ids = new Map<string, string>();
  for (const label of parentsFirst(snapshot.labels)) {
    const parentId = optionalId(ids, label.parentId);
    const match = destination.labels.find(
      (candidate) =>
        candidate.name === label.name &&
        candidate.parentId === (parentId ?? null),
    );
    if (match && match.isGroup !== label.isGroup) {
      throw new Error(
        `Destination label "${label.name}" has a conflicting group type.`,
      );
    }
    const id = match?.id ?? destinationId(destination.teamId, label.id);
    ids.set(label.id, id);
    if (match) continue;
    const { name, description, color, isGroup, groupType, retiredAt } = label;
    operations.push({
      name: "issueLabelCreate",
      input: {
        id,
        teamId: destination.teamId,
        name,
        description: description ?? undefined,
        color,
        isGroup,
        groupType: groupType ?? undefined,
        parentId,
        retiredAt: retiredAt ?? undefined,
      },
    });
  }
  return ids;
}

function projectFields(project: SourceProject) {
  return {
    name: project.name,
    description: project.description,
    content: project.content ?? undefined,
    color: project.color ?? undefined,
    icon: project.icon ?? undefined,
    priority: project.priority,
    sortOrder: project.sortOrder,
    startDate: project.startDate ?? undefined,
    startDateResolution: project.startDateResolution ?? undefined,
    targetDate: project.targetDate ?? undefined,
    targetDateResolution: project.targetDateResolution ?? undefined,
  };
}

function projectStatusId(status: Status, destination: Destination): string {
  const candidates = destination.projectStatuses.filter(
    (candidate) => candidate.type === status.type,
  );
  const match =
    candidates.find((candidate) => candidate.name === status.name) ??
    candidates[0];
  if (!match)
    throw new Error(
      `Destination workspace has no "${status.type}" project status.`,
    );
  return match.id;
}

function planProjects(
  snapshot: Snapshot,
  destination: Destination,
  operations: Operation[],
) {
  const ids = new Map<string, string>();
  for (const project of snapshot.projects) {
    const { id: sourceId, status, milestones } = project;
    const id = destinationId(destination.teamId, sourceId);
    ids.set(sourceId, id);
    if (!destination.existingIds.has(id)) {
      operations.push({
        name: "projectCreate",
        input: {
          ...projectFields(project),
          id,
          teamIds: [destination.teamId],
          statusId: projectStatusId(status, destination),
          useDefaultTemplate: false,
        },
      });
    }
    for (const milestone of milestones) {
      const milestoneId = destinationId(destination.teamId, milestone.id);
      ids.set(milestone.id, milestoneId);
      if (!destination.existingIds.has(milestoneId)) {
        operations.push({
          name: "projectMilestoneCreate",
          input: { ...milestone, id: milestoneId, projectId: id },
        });
      }
    }
  }
  return ids;
}

type ReferenceIds = {
  states: Map<string, string>;
  labels: Map<string, string>;
  projects: Map<string, string>;
};

function issueInput(
  issue: SourceIssue,
  ids: ReferenceIds,
): Record<string, unknown> {
  return {
    title: issue.title,
    description: issue.description ?? undefined,
    priority: issue.priority,
    estimate: issue.estimate ?? undefined,
    createdAt: issue.createdAt,
    completedAt: issue.completedAt ?? undefined,
    dueDate: issue.dueDate ?? undefined,
    sortOrder: issue.sortOrder,
    subIssueSortOrder: issue.subIssueSortOrder ?? undefined,
    stateId: mappedId(ids.states, issue.stateId),
    labelIds: issue.labelIds.map((labelId) => mappedId(ids.labels, labelId)),
    projectId: optionalId(ids.projects, issue.projectId),
    projectMilestoneId: optionalId(ids.projects, issue.projectMilestoneId),
  };
}

type IssuePlanContext = {
  destination: Destination;
  references: ReferenceIds;
  operations: Operation[];
};

function planIssues(snapshot: Snapshot, context: IssuePlanContext) {
  const { destination, references, operations } = context;
  const ids = new Map(
    snapshot.issues.map((issue) => [
      issue.id,
      destinationId(destination.teamId, issue.id),
    ]),
  );
  for (const issue of parentsFirst(snapshot.issues)) {
    const id = mappedId(ids, issue.id);
    if (destination.existingIds.has(id)) continue;
    operations.push({
      name: "issueCreate",
      input: {
        ...issueInput(issue, references),
        id,
        teamId: destination.teamId,
        parentId: optionalId(ids, issue.parentId),
        preserveSortOrderOnCreate: true,
        useDefaultTemplate: false,
      },
    });
  }
  for (const relation of snapshot.relations) {
    const id = destinationId(destination.teamId, relation.id);
    if (destination.existingIds.has(id)) continue;
    operations.push({
      name: "issueRelationCreate",
      input: {
        id,
        issueId: mappedId(ids, relation.issueId),
        relatedIssueId: mappedId(ids, relation.relatedIssueId),
        type: relation.type,
      },
    });
  }
  return ids;
}

export function planImport(
  snapshot: Snapshot,
  destination: Destination,
): Operation[] {
  if (destination.teamId === snapshot.sourceTeamId) {
    throw new Error(
      "Choose a destination team other than the source Narrowleaf team.",
    );
  }
  const operations: Operation[] = [];
  const states = planStates(snapshot, destination, operations);
  const labels = planLabels(snapshot, destination, operations);
  const projects = planProjects(snapshot, destination, operations);
  const issues = planIssues(snapshot, {
    destination,
    references: { states, labels, projects },
    operations,
  });
  for (const [name, records, ids] of [
    ["issueArchive", snapshot.issues, issues],
    ["projectArchive", snapshot.projects, projects],
  ] as const) {
    for (const record of records) {
      const id = mappedId(ids, record.id);
      if (record.archivedAt && !destination.archivedIds.has(id))
        operations.push({ name, input: { id } });
    }
  }
  return operations;
}
