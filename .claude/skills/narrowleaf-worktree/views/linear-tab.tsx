import type { ExplainOffer } from "../library/explanations";
import { describeLinear, type LinearLines } from "../library/linear-evidence";
import type { LinearView } from "../types";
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

function selectionLine(ui: Ui, view: LinearView) {
  const { Text } = ui;
  if (view.selection === null) {
    return (
      <Text dimColor>No issue is selected and the branch names none.</Text>
    );
  }
  const origin =
    view.selection.origin === "branch" ? "from the branch name" : "typed here";
  const verified = view.isVerified ? "verified in Linear" : "not verified";
  return (
    <Text dimColor>
      {`Selected ${view.selection.identifier} (${origin}), ${verified}`}
    </Text>
  );
}

function evidenceBlock(ui: Ui, lines: LinearLines) {
  const { Box, Text, Link } = ui;
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text weight="semibold">{lines.heading}</Text>
      <Text dimColor={!lines.isStale}>{lines.freshness}</Text>
      <Text>{lines.grooming}</Text>
      <Text weight="semibold">
        {lines.blockers.length === 0 ? "No open blockers" : "Open blockers"}
      </Text>
      {lines.blockers.map((blocker) =>
        blocker.url === null ? (
          <Text>{blocker.text}</Text>
        ) : (
          <Link href={blocker.url} label={blocker.text} />
        ),
      )}
      <Text weight="semibold">Acceptance criteria</Text>
      {lines.criteria.length === 0 ? <Text dimColor>None listed.</Text> : null}
      {lines.criteria.map((criterion) => (
        <Text>{`${criterion.mark}  ${criterion.text}`}</Text>
      ))}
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
  const lines = describeLinear(view, model.now);
  return (
    <Box flexDirection="column">
      <Input
        key="linear:issue"
        label="Issue"
        placeholder="NL-84, or empty for the branch's issue"
        submitLabel="select"
        onSubmit={(text) => handlers.select(text)}
      />
      {selectionLine(ui, view)}
      {view.isLoading ? <Text>Reading Linear…</Text> : null}
      {view.error === null ? null : <Text>{`Linear: ${view.error}`}</Text>}
      {lines === null ? null : evidenceBlock(ui, lines)}
      {model.offer.isOffered ? (
        <Button
          key="linear:explain"
          label={model.offer.label}
          hotkey="e"
          onPress={handlers.explain}
        />
      ) : null}
      {model.note === null ? null : <Text dimColor>{model.note}</Text>}
    </Box>
  );
}
