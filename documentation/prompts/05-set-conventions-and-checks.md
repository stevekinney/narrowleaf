# 05. Set conventions and checks

Write down your pet peeves as rules, then make the tooling catch an agent that drifts from them.

## Name the conventions

```text
Let's define the ground rules and conventions for this codebase, then work out which
ESLint rules and other checks we need so we catch it if an agent ever drifts from
them. For example:

- <naming rule, e.g. every file name is kebab-case>
- <wording rule, e.g. full words, not abbreviations: "documentation", not "docs";
  "application", not "app">
```

## Add readability limits

```text
More rules to set up as lint rules:

- Files can't be over <N> lines of code, not counting blank lines and comments.
  Warn at <M>.
- No versioned file names: no -2, -old, -legacy or anything like them.
- Cyclomatic complexity no higher than <N>.
- Anything else that would make this code hard to read.

Spec these out. Use AskUserQuestion for any other lint rules on this theme that we
haven't considered.
```

## Enforce them on every commit

```text
Set up <hook runner, e.g. Lefthook> for our Git hooks, so linting and formatting run on
every commit.
```

```text
Install ESLint now. Check every rule against throwaway files that break it on purpose,
then delete them.
```
