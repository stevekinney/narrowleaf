import { expect, test } from "claude-code/testing";

import {
  refusalFor,
  registerGuardCommands,
} from "../hooks/conversation/guard-commands";

const refused: [string, string][] = [
  ["pkill -f vite", "pkill -f vite"],
  ['pkill -f "react-router dev"', "react-router dev"],
  ["sudo pkill -9 -f vite", "Never `pkill -f vite`"],
  ["git commit -m wip --no-verify", "--no-verify"],
  ["git -C /tmp push --no-verify", "--no-verify"],
  ["git commit -nm wip", "--no-verify"],
  ["pnpm run lint && git commit --no-verify -m x", "--no-verify"],
  ["gh pr merge 51 --squash", "Only the owner merges"],
  ["gh --repo a/b pr merge 51", "Only the owner merges"],
  ["git push --force origin main", "force-push"],
  ["git push -f", "force-push"],
  ["git push -fu origin topic", "force-push"],
  ["git push origin topic --force-with-lease", "force-push"],
  ["git push origin +topic", "force-push"],
  ['bash -c "git push --force"', "force-push"],
  ["echo $(pkill -f vite)", "pkill -f vite"],
  ['pkill "-f" vite', "pkill -f vite"],
  ["pkill '--full' vite", "pkill -f vite"],
  ['git commit "--no-verify" -m wip', "--no-verify"],
  ["git commit -m wip '-n'", "--no-verify"],
  ['git push "--force" origin topic', "force-push"],
  ['git "push" "-f"', "force-push"],
  ['bash "-c" "git push --force"', "force-push"],
  ['FOO="bar" pkill -f vite', "pkill -f vite"],
  ["CI='true' git commit --no-verify -m x", "--no-verify"],
  ['A=1 B="two words" git push --force', "force-push"],
  ["sudo -u root pkill -f vite", "pkill -f vite"],
  ["env -i PATH=/bin pkill -f vite", "pkill -f vite"],
  ["nice -n 5 git commit --no-verify", "--no-verify"],
  ["/usr/bin/sudo -- git push -f", "force-push"],
  ['echo "$(pkill -f vite)"', "pkill -f vite"],
  ['result="$(git commit --no-verify -m x)"', "--no-verify"],
  ['echo "done: `git push --force`"', "force-push"],
  ['echo "$(git commit -m "x" --no-verify)"', "--no-verify"],
  ["cat <<EOF\n$(pkill -f vite)\nEOF", "pkill -f vite"],
  ["git push origin main", "Never push to `main`"],
  ["git push origin HEAD:refs/heads/main", "Never push to `main`"],
  ["git push -u origin topic:main", "Never push to `main`"],
  ["git push origin :main", "Never push to `main`"],
  ["git push origin topic main", "Never push to `main`"],
  ["git push --all origin", "Never push to `main`"],
  ["git push --mirror origin", "Never push to `main`"],
  ["if true; then pkill -f vite; fi", "pkill -f vite"],
  ["for process in vite; do pkill -f vite; done", "pkill -f vite"],
  ["while ! git push --force; do sleep 1; done", "force-push"],
  ["{ git commit --no-verify -m x; }", "--no-verify"],
  ["! gh pr merge 60", "Only the owner merges"],
  ["function f { pkill -f vite; }", "pkill -f vite"],
  ["if true\nthen\n  git push origin main\nfi", "Never push to `main`"],
  ["timeout 5 pkill -f vite", "pkill -f vite"],
  ["timeout --signal KILL 5s git push --force", "force-push"],
  ["echo x | xargs pkill -f vite", "pkill -f vite"],
  ["xargs -n 1 git commit --no-verify -m", "--no-verify"],
  ["setsid pkill -f vite", "pkill -f vite"],
  ["stdbuf -o L git push origin main", "Never push to `main`"],
  ["watch -n 1 pkill -f vite", "pkill -f vite"],
  ["find . -maxdepth 0 -exec pkill -f vite \\;", "pkill -f vite"],
  ["find . -execdir git push --force {} +", "force-push"],
  ["git -c alias.p='push --force' p", "force-push"],
  ["git -c 'alias.k=!pkill -f vite' k", "pkill -f vite"],
  ["2>/dev/null pkill -f vite", "pkill -f vite"],
  ["2>/dev/null git commit --no-verify -m x", "--no-verify"],
  ["> out.txt pkill -f vite", "pkill -f vite"],
  ["2>&1 >>log git push --force", "force-push"],
  ["{fd}>log gh pr merge 60", "Only the owner merges"],
  ["</dev/null git push origin main", "Never push to `main`"],
  ["git push 2> err.txt origin main", "Never push to `main`"],
  ["cat <(pkill -f vite)", "pkill -f vite"],
  ["diff >(git push --force) x", "force-push"],
  ["pkill -f vite 2>&1 | cat", "pkill -f vite"],
  ["bash <<'SH'\npkill -f vite\nSH", "pkill -f vite"],
  ["sh -s <<EOF\necho start\ngit push --force\nEOF", "force-push"],
  ["cat <<'X' | bash\ngit commit --no-verify -m x\nX", "--no-verify"],
  ["bash <<< 'pkill -f vite'", "pkill -f vite"],
  ["echo 'git push origin main' | sh", "Never push to `main`"],
  ["printf 'echo hi\\npkill -f vite\\n' | bash", "pkill -f vite"],
  ["git \\\n push origin HEAD:main", "Never push to `main`"],
  ["pkill \\\n  -f \\\n  vite", "pkill -f vite"],
  ["git commit -m x \\\n--no-verify", "--no-verify"],
  ['bash -c "git push \\\n--force"', "force-push"],
  ["bash -c $'pkill -f vite'", "pkill -f vite"],
  ["$'pkill' -f vite", "pkill -f vite"],
  ["bash -c $'git push \\x2d\\x2dforce'", "force-push"],
  ["bash -c $'echo hi\\ngit push origin main'", "Never push to `main`"],
  ["pkill $'\\055f' vite", "pkill -f vite"],
  ['git $"push" --force', "force-push"],
];

for (const [command, quoted] of refused) {
  test(`refuses ${command}`, () => {
    expect(refusalFor(command)).toContain(quoted);
  });
}

const allowed = [
  'echo "--no-verify"',
  "git commit -m 'never use --no-verify'",
  "git commit -am wip",
  "git commit -m wip",
  "git push origin topic",
  "git push -u origin topic",
  "git push --dry-run -n",
  "pkill -f something-else",
  "pkill vite-sibling",
  "node scripts/worktree-dev.ts stop",
  "gh pr view 51",
  "gh pr create --title merge",
  "pnpm run merge-into-project-branch 51",
  "git log --grep='git push --force'",
  "git push origin -- --force",
  "git push origin main:topic",
  "git push origin refs/heads/topic:refs/heads/main-notes",
  "git push origin maintenance",
  "git fetch origin main",
  "if git diff --quiet; then echo clean; fi",
  "for file in a b; do echo $file; done",
  "timeout 5 git status",
  "find . -name '*.ts' -exec grep -l vite {} +",
  "git -c alias.st=status st",
  "echo vite > pkill",
  "git status 2>/dev/null",
  "echo hi >main && git push origin topic",
  "cat <<< 'git push --force'",
  "cat <<'EOF' > notes.md\npkill -f vite\nEOF",
  "echo 'pkill -f vite' | grep vite",
  "bash scripts/check.sh <<'EOF'\npkill -f vite\nEOF",
  "echo 'pkill -f vite' || bash",
  "echo $'pkill -f vite'",
  'FOO="pkill -f vite" echo hi',
  "env FOO=bar git status",
  "echo '$(pkill -f vite)'",
  'echo "\\$(pkill -f vite)"',
  "cat <<'EOF'\n$(pkill -f vite)\nEOF",
  "cat <<'EOF'\ngit push --force\npkill -f vite\nEOF\ngit status",
];

for (const command of allowed) {
  test(`lets through ${JSON.stringify(command)}`, () => {
    expect(refusalFor(command)).toBeNull();
  });
}

test("a tool call that breaks a rule comes back denied with the rule quoted", async ($, on) => {
  // The first hook registered is the one nearest the caller, so the guard goes before the stand-in
  // for the tool.
  registerGuardCommands(on, {});
  on("tool.call", () => ({ result: { stdout: "ran" }, text: "ran" }));

  const denied = await $.tool.call({ tool: "Bash", command: "gh pr merge 51" });
  expect(JSON.stringify(denied)).toContain("Only the owner merges into `main`");

  const passed = await $.tool.call({ tool: "Bash", command: "git status" });
  expect(JSON.stringify(passed)).not.toContain("narrowleaf-worktree refused");
});
