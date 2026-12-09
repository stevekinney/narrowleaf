#!/usr/bin/env bash
# PreToolUse guard for the grand-planner agent (.claude/agents/grand-planner.md).
#
#   grand-planner-guard.sh write   Write and Edit may touch only Research/ and Grand Plans/ in the vault.
#   grand-planner-guard.sh shell   Bash may run only read-only gh and obsidian commands, plus the vault
#                                  index and timestamp scripts.
#
# Exit 0 allows the call. Exit 2 blocks it and sends the message on stderr back to the agent.

set -uo pipefail

mode="${1:-}"
vault="/Users/stevekinney/Vaults/Narrowleaf"
input="$(cat)"

deny() {
  echo "grand-planner: $1" >&2
  exit 2
}

check_write() {
  local path
  path="$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')"
  [[ -n "$path" ]] || deny "no file path given."
  case "$path" in
    */../* | */.. | *$'\n'*) deny "path traversal is not allowed: $path" ;;
  esac
  case "$path" in
    "$vault/Research/"* | "$vault/Grand Plans/"*) exit 0 ;;
  esac
  deny "writes are limited to Research/ and Grand Plans/ in $vault. Refusing $path."
}

check_shell() {
  local command
  command="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"
  [[ -n "$command" ]] || deny "no command given."

  # No chaining, pipes, redirects, substitution or newlines: one plain command per call.
  if [[ "$command" =~ [\;\&\|\`\<\>\$\\] || "$command" == *$'\n'* ]]; then
    deny "chaining, pipes, redirects and substitution are not allowed: $command"
  fi

  # Drop an optional `timeout <seconds> ` prefix, which the vault skill uses.
  command="$(printf '%s' "$command" | sed -E 's/^[[:space:]]+//; s/^timeout [0-9]+ +//')"

  case "$command" in
    gh\ *) check_github "$command" ;;
    obsidian\ *) check_obsidian "$command" ;;
    .agents/skills/obsidian-vault/scripts/build-index.sh\ * | .agents/skills/obsidian-vault/scripts/timestamp.sh | .agents/skills/obsidian-vault/scripts/timestamp.sh\ *) exit 0 ;;
  esac
  deny "Bash is limited to read-only gh, read-only obsidian and the vault index and timestamp scripts. Refusing: $command"
}

check_github() {
  local command="$1"
  # Never a method override, a request body or a file upload.
  if [[ "$command" =~ (^|[[:space:]])(-X|--method|-f|-F|--field|--raw-field|--input)([[:space:]=]|$) ]]; then
    deny "gh calls must be read-only (no method override, fields or input): $command"
  fi
  case "$command" in
    "gh api graphql"*) deny "gh api graphql can write. Use gh pr, gh issue or gh api with a GET path." ;;
    "gh api "*) exit 0 ;;
    "gh pr view"* | "gh pr list"* | "gh pr diff"* | "gh pr checks"* | "gh pr status"*) exit 0 ;;
    "gh issue view"* | "gh issue list"* | "gh issue status"*) exit 0 ;;
    "gh run view"* | "gh run list"*) exit 0 ;;
    "gh release view"* | "gh release list"*) exit 0 ;;
    "gh repo view"* | "gh search "* | "gh status"*) exit 0 ;;
  esac
  deny "gh is limited to read-only subcommands (pr, issue, run, release, repo view, search, api GET). Refusing: $command"
}

check_obsidian() {
  local command="$1"
  # The vault must be named, and only look-up verbs are allowed.
  [[ "$command" == "obsidian vault=Narrowleaf "* ]] || deny "target the vault with: obsidian vault=Narrowleaf <command>."
  local verb="${command#obsidian vault=Narrowleaf }"
  verb="${verb%% *}"
  case "$verb" in
    read | search | search:context | backlinks | links | files | folders | folder | outline | unresolved | vault | properties | property:read | aliases | bases | base:query | base:views | file) exit 0 ;;
  esac
  deny "obsidian is limited to look-up commands. Write notes with Write or Edit in Research/ or Grand Plans/. Refusing: $command"
}

case "$mode" in
  write) check_write ;;
  shell) check_shell ;;
  *) deny "unknown guard mode: $mode" ;;
esac
