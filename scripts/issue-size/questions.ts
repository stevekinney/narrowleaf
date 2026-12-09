// Every question Jev is asked about an issue, in one place, so the wording can be audited and tuned.
// See documentation/decisions/0031-small-issues-take-a-fast-path-to-ready.md.

/** The Jev model the thresholds were tuned against. Change it only after re-running the probe cases. */
export const model = "jev-1.14.0";

export type NoulQuestion = {
  type: "noul";
  instructions: string;
  criteria: { true: string; false: string };
};

/** A kind of change that can take the fast path. One must be a clear yes. */
export const qualifyingQuestions = {
  copy_only: {
    type: "noul",
    instructions:
      "Does the change in `issue` only edit wording that people read, without changing what the code does?",
    criteria: {
      true: "Only text changes, such as a button label, an error message, a heading or a sentence of documentation.",
      false:
        "It also changes behavior, layout, stored data, configuration or code logic.",
    },
  },
  dependency_bump: {
    type: "noul",
    instructions:
      "Does the change in `issue` only move a package listed in `repository.packages_in_use` to a different version?",
    criteria: {
      true: "An upgrade or downgrade of a package already in use, plus at most the small code fixes the new version needs.",
      false:
        "It adds a package that isn't in use yet, or does other work besides the version change.",
    },
  },
  development_tooling: {
    type: "noul",
    instructions:
      "Does the change in `issue` only add or adjust development tooling that never runs in the deployed app?",
    criteria: {
      true: "A lint rule, a formatter setting, a Git hook, a repository script or a development-only package.",
      false:
        "It changes code or packages that run in the deployed Worker or in people's browsers.",
    },
  },
  small_tweak: {
    type: "noul",
    instructions:
      "Is the change in `issue` a small adjustment to something that already exists, that a person could make in a few lines?",
    criteria: {
      true: "Adjusting a spacing, a color, a default value, a limit or a validation rule that's already there.",
      false:
        "Adding a new feature, screen, route, setting or flow, or reworking how something works.",
    },
  },
} satisfies Record<string, NoulQuestion>;

/** A property that sends an issue to the full path. Each must be a clear no. */
export const disqualifyingQuestions = {
  new_runtime_package: {
    type: "noul",
    instructions:
      "Does the change in `issue` add a package that isn't in `repository.packages_in_use` and that runs in the deployed app?",
    criteria: {
      true: "A new library that the Worker or the browser code imports.",
      false:
        "No new package, or only a development-only package such as a linter or test tool.",
    },
  },
  authorization: {
    type: "noul",
    instructions:
      "Does the change in `issue` touch sign-in, sessions, passkeys, invite codes or which person's data a request can reach?",
    criteria: {
      true: "It edits how people sign in, stay signed in or sign up, or how a request is matched to its owner's data.",
      false: "None of sign-in, sessions or data ownership is involved.",
    },
  },
  stored_data: {
    type: "noul",
    instructions:
      "Does the change in `issue` change what is stored, such as a table, a column, a migration or the shape of saved data?",
    criteria: {
      true: "The database schema or the shape of a saved record changes.",
      false: "Stored data keeps the same shape.",
    },
  },
  user_journey: {
    type: "noul",
    instructions:
      "Does the change in `issue` change the steps a person takes in the app, or add a new screen?",
    criteria: {
      true: "A step is added, removed or reordered, a control does something new, or a new page appears.",
      false:
        "The steps stay the same, even if the wording or styling on an existing screen changes.",
    },
  },
  open_choice: {
    type: "noul",
    instructions:
      "Does `issue` leave a choice for someone to make, such as which approach, package, behavior or wording to use?",
    criteria: {
      true: "It lists options, asks a question, or says something is still to be decided.",
      false: "It says exactly what to change.",
    },
  },
  several_changes: {
    type: "noul",
    instructions: "Does `issue` ask for more than one separate change?",
    criteria: {
      true: "Two or more unrelated edits that could each be done on their own.",
      false:
        "One change, even if it touches a few files or includes the follow-up fixes the change itself causes, such as fixing what a new lint rule reports.",
    },
  },
} satisfies Record<string, NoulQuestion>;

export type QualifyingQuestion = keyof typeof qualifyingQuestions;
export type DisqualifyingQuestion = keyof typeof disqualifyingQuestions;
export type QuestionIdentifier = QualifyingQuestion | DisqualifyingQuestion;

export type IssueInput = {
  identifier: string;
  title: string;
  description: string;
};

/** The state every question reads: the issue, and the packages the repository already uses. */
export function issueState(issue: IssueInput, packagesInUse: string[]) {
  return {
    issue: {
      identifier: issue.identifier,
      title: issue.title,
      description: issue.description,
    },
    repository: {
      about:
        "Narrowleaf, a to-do app built with React Router on one Cloudflare Worker, with each person's data in their own SQLite Durable Object.",
      packages_in_use: packagesInUse,
    },
  };
}

export function allQuestions(): Record<QuestionIdentifier, NoulQuestion> {
  return { ...qualifyingQuestions, ...disqualifyingQuestions };
}
