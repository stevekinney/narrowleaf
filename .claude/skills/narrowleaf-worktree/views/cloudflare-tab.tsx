import { describeCloudflare } from "../library/cloudflare-evidence";
import type { ExplainOffer } from "../library/explanations";
import type { CloudflareView } from "../types";
import type { Ui } from "./elements";

export type CloudflareTabModel = {
  view: CloudflareView;
  offer: ExplainOffer;
  note: string | null;
  now: number;
};

export function cloudflareTab(
  ui: Ui,
  model: CloudflareTabModel,
  explain: () => unknown,
) {
  const { Box, Text, Button } = ui;
  const { view } = model;
  const lines = describeCloudflare(view, model.now);
  return (
    <Box flexDirection="column">
      <Text weight="semibold">{`Cloudflare: ${lines.status}`}</Text>
      {view.isLoading ? <Text>Reading Cloudflare…</Text> : null}
      {lines.freshness === null ? null : (
        <Text dimColor={!lines.isStale}>{lines.freshness}</Text>
      )}
      {lines.rows.map((row) => (
        <Text>{row}</Text>
      ))}
      {lines.historical.length === 0 ? null : (
        <Text weight="semibold">Historical smoke</Text>
      )}
      {lines.historical.map((row) => (
        <Text dimColor>{row}</Text>
      ))}
      {model.offer.isOffered ? (
        <Button
          key="cloudflare:explain"
          label={model.offer.label}
          hotkey="e"
          onPress={explain}
        />
      ) : null}
      {model.note === null ? null : <Text dimColor>{model.note}</Text>}
    </Box>
  );
}
