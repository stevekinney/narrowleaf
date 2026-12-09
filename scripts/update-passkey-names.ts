// Downloads the AAGUID list and writes the lookup that names each passkey after its authenticator.
// Run it with `pnpm run update-passkey-names`; it needs the network.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildPasskeyNames } from "./passkey-names/build-passkey-names.ts";

// The full commit hash, so the output never changes by accident (current on 2026-12-08).
const listCommit = "cbe87dc633b8738b0af3d024055203d585e82071";
const listUrl = `https://raw.githubusercontent.com/passkeydeveloper/passkey-authenticator-aaguids/${listCommit}/combined_aaguid.json`;
const outputPath = resolve(
  import.meta.dirname,
  "../applications/web/application/library/authentication/passkey-names.json",
);

const response = await fetch(listUrl);
if (response.status !== 200) {
  console.error(`Could not download ${listUrl}: ${String(response.status)}`);
  process.exit(1);
}
const names = buildPasskeyNames(await response.json());
writeFileSync(outputPath, `${JSON.stringify(names, null, 2)}\n`);
console.log(
  `Wrote ${String(Object.keys(names).length)} names to ${outputPath}`,
);
