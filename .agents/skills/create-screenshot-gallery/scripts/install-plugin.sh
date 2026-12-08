#!/usr/bin/env bash
# Copies the Narrowleaf screenshots plugin into a vault and turns it on.
# Usage: install-plugin.sh <vault name>. Safe to run again: it replaces the
# plugin's files and reloads it. Needs Obsidian running with the vault open.
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: install-plugin.sh <vault name>" >&2
  exit 2
fi

vault="$1"
source_folder="$(cd "$(dirname "$0")/../obsidian-plugin" && pwd)"
plugin_id="$(node -e 'process.stdout.write(require(process.argv[1]).id)' "$source_folder/manifest.json")"

vault_path="$(timeout 30 obsidian vault="$vault" vault info=path)"
if [[ "$vault_path" == "Vault not found." || ! -d "$vault_path" ]]; then
  echo "Obsidian can't find the vault \"$vault\". Open it in Obsidian, then run this again." >&2
  exit 1
fi

if [[ "$(timeout 30 obsidian vault="$vault" plugins:restrict)" != "off" ]]; then
  echo "Restricted mode is on in \"$vault\", so no community plugin can load. Ask the owner before turning it off." >&2
  exit 1
fi

target="$vault_path/.obsidian/plugins/$plugin_id"
mkdir -p "$target"
cp "$source_folder/manifest.json" "$source_folder/main.js" "$source_folder/styles.css" "$target/"
# Obsidian only notices a new plugin folder after it rescans its manifests.
timeout 30 obsidian vault="$vault" eval code="app.plugins.loadManifests().then(() => 'rescanned')" >/dev/null

if timeout 30 obsidian vault="$vault" plugins:enabled filter=community | grep -qx "$plugin_id"; then
  timeout 30 obsidian vault="$vault" plugin:reload id="$plugin_id"
else
  timeout 30 obsidian vault="$vault" plugin:enable id="$plugin_id" filter=community
fi
timeout 30 obsidian vault="$vault" plugin id="$plugin_id"
