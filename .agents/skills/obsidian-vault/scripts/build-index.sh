#!/usr/bin/env bash
# Regenerates <folder>/+index.md inside a running Obsidian, from each note's
# description property. Usage: build-index.sh <vault name> <folder>, where ""
# is the vault root. Prints a JSON summary, including notes with no description.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "Usage: build-index.sh <vault name> <folder, or \"\" for the root>" >&2
  exit 2
fi

vault="$1"
folder="${2%/}"
folder_literal="$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$folder")"

# The CLI turns the two characters backslash-n into a newline, so the code
# below avoids backslashes and builds newlines with String.fromCharCode(10).
read -r -d '' code <<'JAVASCRIPT' || true
const newline = String.fromCharCode(10);
const pad = (value) => String(value).padStart(2, '0');
const timestamp = () => {
  const now = new Date();
  const offset = -now.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const hours = pad(Math.floor(Math.abs(offset) / 60));
  const minutes = pad(Math.abs(offset) % 60);
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  const time = [pad(now.getHours()), pad(now.getMinutes()), pad(now.getSeconds())].join(':');
  return date + 'T' + time + sign + hours + ':' + minutes;
};
const describe = (file) => file && app.metadataCache.getFileCache(file)?.frontmatter?.description;
const byName = (left, right) => left.name.localeCompare(right.name);

const folder = folderPath === '' ? app.vault.getRoot() : app.vault.getAbstractFileByPath(folderPath);
if (!folder || !folder.children) return JSON.stringify({ error: 'Not a folder: ' + folderPath });

const indexPath = folderPath === '' ? '+index.md' : folderPath + '/+index.md';
const missing = [];
const subfolders = folder.children
  .filter((child) => child.children && !child.name.startsWith('.') && !child.name.startsWith('_'))
  .sort(byName)
  .map((child) => {
    const basePath = child.name + '.base';
    if (folderPath === '' && app.vault.getAbstractFileByPath(basePath)?.extension === 'base') {
      return '- [[' + basePath + '|' + child.name + ']]';
    }
    const description = describe(app.vault.getAbstractFileByPath(child.path + '/+index.md'));
    if (!description) missing.push(child.path + '/+index.md');
    return '- [[' + child.path + '/+index|' + child.name + ']]' + (description ? ': ' + description : '');
  });
const notes = folder.children
  .filter((child) => !child.children && child.extension === 'md' && child.name !== '+index.md')
  .sort(byName)
  .map((child) => {
    const description = describe(child);
    if (!description) missing.push(child.path);
    return '- [[' + child.basename + ']]' + (description ? ': ' + description : '');
  });

const title = folderPath === '' ? app.vault.getName() : folder.name;
const sections = ['# ' + title];
if (subfolders.length > 0) sections.push(['## Folders', '', ...subfolders].join(newline));
if (notes.length > 0) sections.push(['## Notes', '', ...notes].join(newline));
const body = sections.join(newline + newline) + newline;

const existing = app.vault.getAbstractFileByPath(indexPath);
const previous = existing ? { ...app.metadataCache.getFileCache(existing)?.frontmatter } : {};
if (existing) {
  const text = await app.vault.read(existing);
  const end = app.metadataCache.getFileCache(existing)?.frontmatterPosition?.end.offset ?? 0;
  const complete = ['description', 'created', 'modified', 'type'].every((key) => previous[key]);
  if (complete && text.slice(end).trim() === body.trim()) {
    return JSON.stringify({ index: indexPath, changed: false, missingDescriptions: missing });
  }
  await app.vault.modify(existing, newline + body);
} else {
  await app.vault.create(indexPath, newline + body);
}

const now = timestamp();
const file = app.vault.getAbstractFileByPath(indexPath);
await app.fileManager.processFrontMatter(file, (frontmatter) => {
  for (const key of Object.keys(frontmatter)) delete frontmatter[key];
  frontmatter.description = previous.description ?? 'Everything in ' + title + '.';
  frontmatter.created = previous.created ?? now;
  frontmatter.modified = now;
  frontmatter.type = 'index';
});
return JSON.stringify({ index: indexPath, changed: true, missingDescriptions: missing });
JAVASCRIPT

result="$(obsidian vault="$vault" eval code="(async () => { const folderPath = ${folder_literal};${code} })()")"
if [[ "$result" == *"Vault not found."* ]]; then
  echo "Obsidian can't see the vault \"$vault\". Open it in Obsidian first." >&2
  exit 1
fi
if [[ "$result" == Error:* ]]; then
  echo "$result" >&2
  exit 1
fi
echo "${result#=> }"
