import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  destinationId,
  planImport,
  readSnapshot,
} from "./linear-import-plan.ts";
import type { Destination, Operation, Snapshot } from "./linear-import-plan.ts";

type Variables = Record<string, unknown>;
type Request = <Result>(
  query: string,
  variables?: Variables,
) => Promise<Result>;
type Connection<Row> = {
  nodes: Row[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};
type Row = { id: string; archivedAt: string | null };
type Team = { id: string; name: string; key: string };
type Target = { team: Team; organization: { name: string } };

const pageFields = "pageInfo { hasNextPage endCursor }";
const createMutations = {
  workflowStateCreate: ["WorkflowStateCreateInput", "workflowState"],
  issueLabelCreate: ["IssueLabelCreateInput", "issueLabel"],
  projectCreate: ["ProjectCreateInput", "project"],
  projectMilestoneCreate: ["ProjectMilestoneCreateInput", "projectMilestone"],
  issueCreate: ["IssueCreateInput", "issue"],
  issueRelationCreate: ["IssueRelationCreateInput", "issueRelation"],
} as const;

function linearRequest(apiKey: string): Request {
  return async <Result>(query: string, variables: Variables = {}) => {
    const response = await fetch("https://api.linear.app/graphql", {
      method: "POST",
      headers: { Authorization: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const result = (await response.json()) as {
      data?: Result;
      errors?: { message: string }[];
    };
    if (!response.ok || result.errors?.length || result.data === undefined) {
      const details = result.errors?.map((error) => error.message).join("; ");
      throw new Error(
        `Linear API (HTTP ${String(response.status)})${details ? `: ${details}` : ""}`,
      );
    }
    return result.data;
  };
}

async function allPages<RowType>(
  getPage: (after: string | null) => Promise<Connection<RowType>>,
) {
  const rows: RowType[] = [];
  let after: string | null = null;
  for (;;) {
    const page = await getPage(after);
    rows.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) return rows;
    const next = page.pageInfo.endCursor;
    if (!next || next === after)
      throw new Error("Linear returned an invalid pagination cursor.");
    after = next;
  }
}

type NestedSelection = {
  entity: "team" | "project" | "issue";
  connection: string;
  fields: string;
};

function nestedRows<RowType>(
  request: Request,
  id: string,
  selection: NestedSelection,
) {
  const { entity, connection, fields } = selection;
  return allPages(async (after) => {
    const result = await request<
      Record<string, Record<string, Connection<RowType>>>
    >(
      `query ReadConnection($id: String!, $after: String) {
        ${entity}(id: $id) {
          ${connection}(first: 50, after: $after, includeArchived: true) {
            nodes { ${fields} }
            ${pageFields}
          }
        }
      }`,
      { id, after },
    );
    const page = result[entity]?.[connection];
    if (!page)
      throw new Error(`Linear did not return ${entity}.${connection}.`);
    return page;
  });
}

function teamRows<RowType>(
  request: Request,
  teamId: string,
  selection: Omit<NestedSelection, "entity">,
) {
  return nestedRows<RowType>(request, teamId, { entity: "team", ...selection });
}

type NestedInventory = {
  sourceIds: string[];
  existingRows: Row[];
  selection: NestedSelection;
};

async function importedChildren(
  request: Request,
  teamId: string,
  inventory: NestedInventory,
) {
  const sourceIds = new Set(
    inventory.sourceIds.map((id) => destinationId(teamId, id)),
  );
  const children: { id: string }[] = [];
  for (const row of inventory.existingRows) {
    if (sourceIds.has(row.id))
      children.push(
        ...(await nestedRows<{ id: string }>(
          request,
          row.id,
          inventory.selection,
        )),
      );
  }
  return children;
}

function destinationRows(request: Request, teamId: string) {
  return Promise.all([
    teamRows<Destination["states"][number] & Row>(request, teamId, {
      connection: "states",
      fields: "id name type archivedAt",
    }),
    teamRows<{
      id: string;
      name: string;
      isGroup: boolean;
      parent: { id: string } | null;
      archivedAt: string | null;
      retiredAt: string | null;
    }>(request, teamId, {
      connection: "labels",
      fields: "id name isGroup parent { id } archivedAt retiredAt",
    }),
    allPages(
      async (after) =>
        (
          await request<{
            projectStatuses: Connection<Destination["projectStatuses"][number]>;
          }>(
            `query ProjectStatuses($after: String) {
        projectStatuses(first: 50, after: $after) { nodes { id name type } ${pageFields} }
      }`,
            { after },
          )
        ).projectStatuses,
    ),
    teamRows<Row>(request, teamId, {
      connection: "projects",
      fields: "id archivedAt",
    }),
    teamRows<Row>(request, teamId, {
      connection: "issues",
      fields: "id archivedAt",
    }),
  ]);
}

async function destinationInventory(
  request: Request,
  teamId: string,
  snapshot: Snapshot,
): Promise<Destination> {
  const [states, labels, projectStatuses, projects, issues] =
    await destinationRows(request, teamId);
  const [milestones, relations] = await Promise.all([
    importedChildren(request, teamId, {
      sourceIds: snapshot.projects
        .filter((project) => project.milestones.length > 0)
        .map((project) => project.id),
      existingRows: projects,
      selection: {
        entity: "project",
        connection: "projectMilestones",
        fields: "id",
      },
    }),
    importedChildren(request, teamId, {
      sourceIds: [
        ...new Set(snapshot.relations.map((relation) => relation.issueId)),
      ],
      existingRows: issues,
      selection: { entity: "issue", connection: "relations", fields: "id" },
    }),
  ]);
  return {
    teamId,
    states: states.filter((state) => !state.archivedAt),
    labels: labels
      .filter((label) => !label.archivedAt && !label.retiredAt)
      .map(({ id, name, isGroup, parent }) => ({
        id,
        name,
        isGroup,
        parentId: parent?.id ?? null,
      })),
    projectStatuses,
    existingIds: new Set(
      [...projects, ...issues, ...milestones, ...relations].map(
        (row) => row.id,
      ),
    ),
    archivedIds: new Set(
      [...projects, ...issues]
        .filter((row) => row.archivedAt)
        .map((row) => row.id),
    ),
  };
}

async function applyOperation(
  request: Request,
  operation: Operation,
): Promise<void> {
  if (
    operation.name === "issueArchive" ||
    operation.name === "projectArchive"
  ) {
    const result = await request<{ change: { success: boolean } }>(
      `mutation Archive($id: String!) { change: ${operation.name}(id: $id) { success } }`,
      operation.input,
    );
    if (!result.change.success)
      throw new Error("Linear did not confirm the archive.");
    return;
  }
  const [inputType, field] = createMutations[operation.name];
  const result = await request<{
    change: { success: boolean; record: { id: string } | null };
  }>(
    `mutation Create($input: ${inputType}!) {
      change: ${operation.name}(input: $input) { success record: ${field} { id } }
    }`,
    { input: operation.input },
  );
  if (
    !result.change.success ||
    result.change.record?.id !== operation.input.id
  ) {
    throw new Error("Linear did not confirm the expected record ID.");
  }
}

export async function applyOperations(
  request: Request,
  operations: Operation[],
): Promise<void> {
  for (const operation of operations) {
    try {
      await applyOperation(request, operation);
    } catch (error) {
      throw new Error(`${operation.name} failed for ${operation.input.id}.`, {
        cause: error,
      });
    }
  }
}

function printSnapshot(snapshot: Snapshot): void {
  const milestones = snapshot.projects.reduce(
    (count, project) => count + project.milestones.length,
    0,
  );
  console.log(
    `${snapshot.team.name} (${snapshot.team.key}): ${String(snapshot.issues.length)} issues, ${String(snapshot.projects.length)} projects, ${String(milestones)} milestones, ${String(snapshot.states.length)} workflow states, ${String(snapshot.labels.length)} labels, ${String(snapshot.relations.length)} issue relationships.`,
  );
}

function printPlan(operations: Operation[]): void {
  const counts = new Map<string, number>();
  for (const operation of operations)
    counts.set(operation.name, (counts.get(operation.name) ?? 0) + 1);
  for (const [name, count] of counts)
    console.log(`  ${name}: ${String(count)}`);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      team: { type: "string" },
      apply: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(
      "Usage: bun run import:issues <path-to-file> [--team key-or-uuid [--apply]]",
    );
    return;
  }
  if (positionals.length > 1) throw new Error("Provide one snapshot path.");
  if (values.apply && !values.team)
    throw new Error("--apply requires the destination --team.");
  const path =
    positionals[0] ?? new URL("../.linear/narrowleaf.json", import.meta.url);
  const snapshot = readSnapshot(await readFile(path, "utf8"));
  printSnapshot(snapshot);
  if (values.team) {
    await importSnapshot(snapshot, values.team, values.apply === true);
  } else if (process.stdin.isTTY && process.stdout.isTTY) {
    await interactiveImport(snapshot);
  }
}

async function interactiveImport(snapshot: Snapshot): Promise<void> {
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const team = (
      await terminal.question("Destination Linear team key or UUID: ")
    ).trim();
    if (!team) throw new Error("Enter a destination team key or UUID.");
    await importSnapshot(snapshot, team, async () => {
      const answer = await terminal.question(
        "Apply these changes? Type yes to continue: ",
      );
      return answer.trim().toLowerCase() === "yes";
    });
  } finally {
    terminal.close();
  }
}

async function importSnapshot(
  snapshot: Snapshot,
  team: string,
  apply: boolean | (() => Promise<boolean>),
): Promise<void> {
  const apiKey = process.env.LINEAR_API_KEY;
  if (!apiKey)
    throw new Error(
      "Set LINEAR_API_KEY to a personal API key for the destination workspace.",
    );
  const request = linearRequest(apiKey);
  const target = await request<Target>(
    "query Target($id: String!) { organization { name } team(id: $id) { id key name } }",
    { id: team },
  );
  if (target.team.id === snapshot.sourceTeamId) {
    throw new Error(
      "Choose a destination team other than the source Narrowleaf team.",
    );
  }
  console.log(
    `Destination: ${target.organization.name} / ${target.team.name} (${target.team.key})`,
  );
  const destination = await destinationInventory(
    request,
    target.team.id,
    snapshot,
  );
  const operations = planImport(snapshot, destination);
  console.log(
    `${String(operations.length)} planned changes${apply ? "" : " (dry run)"}.`,
  );
  printPlan(operations);
  if (operations.length === 0) return;
  const confirmed = typeof apply === "function" ? await apply() : apply;
  if (!confirmed) return;
  await applyOperations(request, operations);
  console.log(`Linear confirmed ${String(operations.length)} changes.`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
