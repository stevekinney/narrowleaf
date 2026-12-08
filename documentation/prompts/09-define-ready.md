# 09. Define ready

Decide what an issue needs before anyone works on it, then give agents skills that apply that definition.

## Define ready

```text
Let's work out what it means for an issue, and for a project, to be ready to work on:
the definition of ready we'll use. New issues start in Backlog. When we believe one is
ready, it moves to Ready.

An issue is ready when it has:

- a concrete user story we can fully test in <end-to-end tool>;
- the requirements and acceptance criteria that must be met for it to be done;
- a link or screenshot of any prototype that informed it;
- its blocking and blocked-by relationships.

When we groom an issue, record the commit on main that the research was based on, and
the date. When we pick it up, look at the commits since then to see whether the
research still holds. If files it relies on have changed or moved, re-evaluate it.

While grooming, use AskUserQuestion to settle everything as we go. If I've missed
anything in this definition, use AskUserQuestion to settle that too.
```

## Build skills around it

```text
Now let's set up skills:

- one that breaks a body of work into <issue tracker> issues;
- one that checks whether a given issue is ready;
- one that goes through every ungroomed issue and grooms it until it's ready.

For a project, define what we're trying to achieve, why it matters and where it falls
in the sequence. Use milestones, and set blocking and blocked-by relationships when we
define the issues.
```
