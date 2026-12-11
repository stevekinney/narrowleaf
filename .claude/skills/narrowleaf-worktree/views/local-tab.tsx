import type {
  LocalActionName,
  LocalActionResult,
  LocalObservation,
  LocalState,
} from "../types";
import type { ExplainOffer } from "../library/explanations";
import { ageWords } from "../library/freshness";
import {
  availableActions,
  headlineFor,
  type LocalActions,
} from "../library/local-status";
import type { Ui } from "./elements";

export type LocalTabModel = {
  observation: LocalObservation | null;
  busy: LocalActionName | "refresh" | null;
  result: LocalActionResult | null;
  offer: ExplainOffer;
  note: string | null;
  now: number;
};

export type LocalTabHandlers = {
  run: (action: LocalActionName) => unknown;
  explain: () => unknown;
};

const stateLook: Record<LocalState, { mark: string; color: string }> = {
  ready: { mark: "●", color: "success" },
  starting: { mark: "◐", color: "warning" },
  queued: { mark: "◐", color: "warning" },
  paused: { mark: "◐", color: "warning" },
  stopped: { mark: "○", color: "subtle" },
  failed: { mark: "●", color: "error" },
  unavailable: { mark: "●", color: "error" },
  external: { mark: "●", color: "warning" },
};

const actionButtons: readonly {
  action: LocalActionName;
  label: string;
  hotkey: string;
}[] = [
  { action: "start", label: "Start", hotkey: "s" },
  { action: "stop", label: "Stop", hotkey: "x" },
  { action: "logs", label: "Logs", hotkey: "l" },
];

// Only what can be pressed is drawn. A disabled action is not a control, and the state line
// already says why nothing is offered.
function actionRow(
  ui: Ui,
  actions: LocalActions,
  model: LocalTabModel,
  handlers: LocalTabHandlers,
) {
  const { Box, Button, Text } = ui;
  if (model.busy !== null && model.busy !== "refresh") {
    return <Text dimColor>{`Running ${model.busy}…`}</Text>;
  }
  return (
    <Box flexDirection="row" gap={1}>
      {actionButtons
        .filter((entry) => actions[entry.action].isEnabled)
        .map((entry) => (
          <Button
            key={`local:${entry.action}`}
            label={entry.label}
            hotkey={entry.hotkey}
            onPress={() => handlers.run(entry.action)}
          />
        ))}
      {model.offer.isOffered ? (
        <Button
          key="local:explain"
          label={model.offer.label}
          hotkey="e"
          onPress={handlers.explain}
        />
      ) : null}
    </Box>
  );
}

function addresses(ui: Ui, observation: LocalObservation) {
  const { Box, Link, Text } = ui;
  const { httpsUrl, loopbackUrl } = observation.status;
  return (
    <Box flexDirection="column">
      {httpsUrl === undefined ? null : (
        <Link href={httpsUrl} label={httpsUrl} />
      )}
      {loopbackUrl === undefined ? null : (
        <Box flexDirection="row" gap={1}>
          <Text dimColor>loopback</Text>
          <Link href={loopbackUrl} label={loopbackUrl} />
        </Box>
      )}
    </Box>
  );
}

function resultBlock(ui: Ui, result: LocalActionResult | null) {
  const { Box, Text } = ui;
  if (result === null) return null;
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text color={result.isOk ? "success" : "error"} weight="semibold">
        {`${result.action}: ${result.isOk ? "ok" : "did not succeed"}`}
      </Text>
      <Text dimColor>
        {result.output === "" ? "(no output)" : result.output}
      </Text>
    </Box>
  );
}

export function localTab(
  ui: Ui,
  model: LocalTabModel,
  handlers: LocalTabHandlers,
) {
  const { Box, Text } = ui;
  const { observation } = model;
  if (observation === null) {
    return <Text dimColor>Reading this checkout's dev server…</Text>;
  }
  const { status } = observation;
  const look = stateLook[status.state];
  const actions = availableActions(status, model.busy);
  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          <Text color={look.color} weight="semibold">
            {`${look.mark} ${headlineFor(status.state)}`}
          </Text>
          <Text dimColor>{ageWords(observation.receivedAt, model.now)}</Text>
        </Box>
        {status.reason === undefined ? null : (
          <Text color={look.color}>{status.reason}</Text>
        )}
        {observation.isFromCli ? null : (
          <Text dimColor>Read by the plugin, not the CLI.</Text>
        )}
      </Box>
      {addresses(ui, observation)}
      {actionRow(ui, actions, model, handlers)}
      {model.note === null ? null : <Text dimColor>{model.note}</Text>}
      {resultBlock(ui, model.result)}
    </Box>
  );
}
