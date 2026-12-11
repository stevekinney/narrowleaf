import type { EngineInterface } from "claude-code";

import { bandText, textColumns } from "../library/band-summary";
import { readLinear, readLocal } from "../library/state";
import type { Ui } from "./elements";

type Engine = EngineInterface;

export type BandOptions = {
  bodyColumns: number;
  openDetails: () => unknown;
};

export async function band($: Engine, ui: Ui, options: BandOptions) {
  const { Box, Text, Button } = ui;
  const text = bandText(
    {
      local: await readLocal($),
      linear: await readLinear($),
      now: await $.clock.now(),
    },
    textColumns(options.bodyColumns),
  );
  return (
    <Box flexDirection="row" gap={1}>
      <Text wrap="truncate-end">{text}</Text>
      <Button
        key="details"
        label="Details"
        hotkey="d"
        onPress={options.openDetails}
      />
    </Box>
  );
}
