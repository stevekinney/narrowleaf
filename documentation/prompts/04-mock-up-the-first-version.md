# 04. Mock up the first version

Design every screen of the steel thread on a canvas before building it, then push the design through data volume, failure and accessibility.

## Start the mockups

```text
Let's take the spec below and build a set of mockups for what the first version
might look like.

<paste the steel thread prompt from stage 03>
```

```text
Neat, but let's build out the responsive views as well.
```

## Apply the theme

```text
<paste a theme brief>
```

The brief names the component library, the brand color, the base radius, the spacing unit, the type scale, the body, heading and code fonts, and a table of semantic color roles (`background`, `foreground`, `primary`, `muted`, `destructive`, `border`, `ring`, `success`, `warning` and the rest) for light and dark mode, with a note that every contrast check passes.

## Review it with comments

Comment on the exact element that bothers you. The comments that shaped this project's interface became rules in `CLAUDE.md`:

```text
This doesn't read as a sort control at all.
```

```text
This label can be screen-reader-only.
```

```text
Can we put the button inside the input?
```

```text
The navigation will hold many more items, so it shouldn't be used to switch between
<two filters of one list>.
```

```text
Can we put this in a menu, since it's destructive?
```

```text
We don't need this extra prose.
```

```text
We don't need this for the first version, but make sure we can support it later.
```

```text
Get rid of the pattern of putting everything inside cards, with cards and tables
inside cards.
```

## Check it against the roadmap

```text
Talk to the <architecture session> to get a sense of the longer-term roadmap, and make
sure our designs accommodate it without painting us into a corner.
```

## Design every state, not just the happy path

```text
This looks great with <a handful of> items. Now imagine it with pathological amounts
of data. How do we handle pagination and empty states? I want to see error states,
what happens if we're offline when it loads, a 500, a session that expires midway
through, and everything else that can go wrong.

Make those changes to the design, then give me a list of every failure or state we
haven't accounted for, and put initial versions in place as we go.
```

```text
Take all of these edge cases back to the <architecture session>, so the architecture
is set up to handle them too.
```

## Audit accessibility

```text
Consider keyboard navigation and other accessibility concerns, and audit the design
to make sure it meets <accessibility target, e.g. WCAG 2.2 AA>.
```
