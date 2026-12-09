import type {
  LocalActionName,
  LocalActionResult,
  LocalObservation,
} from "../types";
import type { ExplainOffer } from "../library/explanations";
import { describeAge } from "../library/freshness";
import {
  availableActions,
  describeLocal,
  type Availability,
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

type ActionLineProperties = {
  name: string;
  key: string;
  hotkey: string;
  availability: Availability;
  onPress: () => unknown;
};

// An action the CLI would refuse is not a Button: it is a line that says why.
function actionLine(ui: Ui, line: ActionLineProperties) {
  const { Button, Text } = ui;
  return line.availability.isEnabled ? (
    <Button
      key={line.key}
      label={line.name}
      hotkey={line.hotkey}
      onPress={line.onPress}
    />
  ) : (
    <Text
      dimColor
    >{`${line.name} unavailable: ${line.availability.reason}`}</Text>
  );
}

function actionsBlock(
  ui: Ui,
  actions: LocalActions,
  handlers: LocalTabHandlers,
) {
  const { Box, Link, Text } = ui;
  return (
    <Box flexDirection="column" marginTop={1}>
      {actionLine(ui, {
        name: "Start",
        key: "local:start",
        hotkey: "s",
        availability: actions.start,
        onPress: () => handlers.run("start"),
      })}
      {actionLine(ui, {
        name: "Stop",
        key: "local:stop",
        hotkey: "x",
        availability: actions.stop,
        onPress: () => handlers.run("stop"),
      })}
      {actionLine(ui, {
        name: "Logs",
        key: "local:logs",
        hotkey: "l",
        availability: actions.logs,
        onPress: () => handlers.run("logs"),
      })}
      {actions.openApplication.url === null ? (
        <Text dimColor>
          {`Open app unavailable: ${actions.openApplication.reason}`}
        </Text>
      ) : (
        <Link
          href={actions.openApplication.url}
          label={`Open app: ${actions.openApplication.url}`}
        />
      )}
    </Box>
  );
}

function resultBlock(ui: Ui, result: LocalActionResult | null) {
  const { Box, Text } = ui;
  if (result === null) return null;
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text weight="semibold">
        {`${result.action}: ${result.isOk ? "ok" : "did not succeed"}`}
      </Text>
      <Text>{result.output === "" ? "(no output)" : result.output}</Text>
    </Box>
  );
}

function addressLinks(ui: Ui, observation: LocalObservation) {
  const { Box, Link } = ui;
  const { status } = observation;
  return (
    <Box flexDirection="column">
      {status.httpsUrl === undefined ? null : (
        <Link href={status.httpsUrl} label={`HTTPS: ${status.httpsUrl}`} />
      )}
      {status.loopbackUrl === undefined ? null : (
        <Link
          href={status.loopbackUrl}
          label={`Loopback: ${status.loopbackUrl}`}
        />
      )}
    </Box>
  );
}

export function localTab(
  ui: Ui,
  model: LocalTabModel,
  handlers: LocalTabHandlers,
) {
  const { Box, Text, Button } = ui;
  const { observation } = model;
  if (observation === null) {
    return <Text dimColor>Reading this checkout's dev server…</Text>;
  }
  const actions = availableActions(observation.status, model.busy);
  const age = describeAge(observation.receivedAt, model.now, 30_000);
  const lines = describeLocal(observation).filter(
    (line) => !line.startsWith("HTTPS:") && !line.startsWith("Loopback:"),
  );
  return (
    <Box flexDirection="column">
      {lines.map((line, index) => (
        <Text weight={index === 0 ? "semibold" : "regular"}>{line}</Text>
      ))}
      {addressLinks(ui, observation)}
      <Text dimColor>{`Read ${age.text}`}</Text>
      {model.busy === null ? null : <Text>{`Running ${model.busy}…`}</Text>}
      {actionsBlock(ui, actions, handlers)}
      {model.offer.isOffered ? (
        <Button
          key="local:explain"
          label={model.offer.label}
          hotkey="e"
          onPress={handlers.explain}
        />
      ) : null}
      {model.note === null ? null : <Text dimColor>{model.note}</Text>}
      {resultBlock(ui, model.result)}
    </Box>
  );
}
