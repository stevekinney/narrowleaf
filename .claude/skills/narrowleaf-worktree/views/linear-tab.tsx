import type { ExplainOffer } from "../library/explanations";
import { ageWords } from "../library/freshness";
import type { IssueEvidence, LinearView } from "../types";
import type { Ui } from "./elements";

export type LinearTabModel = {
  view: LinearView;
  offer: ExplainOffer;
  note: string | null;
  now: number;
};

export type LinearTabHandlers = {
  select: (text: string) => unknown;
  explain: () => unknown;
};

function statusColor(status: string): string {
  const lower = status.toLowerCase();
  if (lower === "done") return "success";
  if (lower.includes("progress") || lower.includes("review")) return "warning";
  if (lower === "canceled" || lower === "cancelled") return "error";
  return "subtle";
}

/** One line: what is selected and whether Linear has confirmed it. */
function selectionLine(ui: Ui, view: LinearView, now: number) {
  const { Box, Text } = ui;
  if (view.selection === null) {
    return <Text dimColor>No issue selected, and the branch names none.</Text>;
  }
  const { evidence } = view;
  if (evidence === null) {
    return (
      <Box flexDirection="row" gap={1}>
        <Text weight="semibold">{view.selection.identifier}</Text>
        <Text color="warning">not verified</Text>
      </Box>
    );
  }
  return (
    <Box flexDirection="row" gap={1}>
      <Text weight="semibold">{evidence.identifier}</Text>
      <Text color={statusColor(evidence.status)}>{evidence.status}</Text>
      {view.observedAt === null ? null : (
        <Text dimColor>{ageWords(view.observedAt, now)}</Text>
      )}
      {view.selection.origin === "branch" ? (
        <Text dimColor>from the branch</Text>
      ) : null}
    </Box>
  );
}

function grooming(evidence: IssueEvidence): string {
  const { state, groomedOn, isStale } = evidence.grooming;
  if (state === "missing") return "Not groomed";
  if (state === "pending") return "Grooming pending";
  const date = groomedOn ?? "date unknown";
  return isStale ? `Groomed ${date}, edited since` : `Groomed ${date}`;
}

function blockersBlock(ui: Ui, evidence: IssueEvidence) {
  const { Box, Text, Link } = ui;
  const open = evidence.blockers.filter((blocker) => blocker.isOpen);
  if (open.length === 0) return null;
  return (
    <Box flexDirection="column">
      <Text weight="semibold" color="warning">
        {`Blocked by ${String(open.length)}`}
      </Text>
      {open.map((blocker) => {
        const label = `${blocker.identifier} ${blocker.title} · ${blocker.status ?? "status unknown"}`;
        return blocker.url === null ? (
          <Text>{label}</Text>
        ) : (
          <Link href={blocker.url} label={label} />
        );
      })}
    </Box>
  );
}

function criteriaBlock(ui: Ui, evidence: IssueEvidence) {
  const { Box, Text } = ui;
  const { criteria } = evidence;
  if (criteria.length === 0) {
    return <Text dimColor>No acceptance criteria listed.</Text>;
  }
  const checked = criteria.filter((criterion) => criterion.isChecked).length;
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1}>
        <Text weight="semibold">Acceptance criteria</Text>
        <Text dimColor>
          {`${String(checked)} of ${String(criteria.length)} checked in Linear`}
        </Text>
      </Box>
      {criteria.map((criterion) => (
        <Box flexDirection="row" gap={1}>
          <Text
            color={criterion.isChecked ? "success" : undefined}
            dimColor={!criterion.isChecked}
          >
            {criterion.isChecked ? "✓" : "○"}
          </Text>
          <Text>{criterion.text}</Text>
        </Box>
      ))}
    </Box>
  );
}

function evidenceBlock(ui: Ui, evidence: IssueEvidence) {
  const { Box, Text } = ui;
  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Text size="heading" weight="semibold">
          {evidence.title}
        </Text>
        <Text dimColor>{grooming(evidence)}</Text>
      </Box>
      {blockersBlock(ui, evidence)}
      {criteriaBlock(ui, evidence)}
    </Box>
  );
}

export function linearTab(
  ui: Ui,
  model: LinearTabModel,
  handlers: LinearTabHandlers,
) {
  const { Box, Text, Input, Button } = ui;
  const { view } = model;
  return (
    <Box flexDirection="column" gap={1}>
      <Input
        key="linear:issue"
        label="Issue"
        placeholder="NL-84"
        submitLabel="Select"
        onSubmit={(text) => handlers.select(text)}
      />
      <Box flexDirection="column">
        {selectionLine(ui, view, model.now)}
        {view.isLoading ? <Text dimColor>Reading Linear…</Text> : null}
        {view.error === null ? null : <Text color="error">{view.error}</Text>}
      </Box>
      {view.evidence === null ? null : evidenceBlock(ui, view.evidence)}
      {model.offer.isOffered ? (
        <Box flexDirection="row">
          <Button
            key="linear:explain"
            label={model.offer.label}
            hotkey="e"
            onPress={handlers.explain}
          />
        </Box>
      ) : null}
      {model.note === null ? null : <Text dimColor>{model.note}</Text>}
    </Box>
  );
}
