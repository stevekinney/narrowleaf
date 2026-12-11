// Right-click rows on the desktop app: open the running app, open the selected Linear issue, and
// ask the model about the text under the pointer. A row exists only when it has something true to
// open; otherwise the menu is left as it was.
import type { On, PluginOptions } from "claude-code";

import { redact } from "../../library/explanations";
import { readLinear, readLocal } from "../../library/state";

const MAXIMUM_QUESTION_CHARACTERS = 2000;

/** The words the person clicked on: a selection first, then code, then a link's text. */
export function clickedText(props: {
  selection?: { text: string };
  code?: { text: string };
  link?: { text?: string };
}): string | null {
  const text = props.selection?.text ?? props.code?.text ?? props.link?.text;
  const trimmed = text?.trim() ?? "";
  // Clicked text can hold a pasted secret: it is cleaned before it reaches the model.
  return trimmed === ""
    ? null
    : redact(trimmed.slice(0, MAXIMUM_QUESTION_CHARACTERS));
}

export function explainQuestion(text: string): string {
  return `Explain this, briefly and in this repository's terms:\n\n${text}`;
}

export function registerContextMenu(on: On, _options: PluginOptions): void {
  on("ui.render", { component: "ContextMenu" }, async ($, event, next) => {
    const local = await readLocal($);
    const linear = await readLinear($);
    const appUrl =
      local?.status.state === "ready" ? (local.status.httpsUrl ?? null) : null;
    const issueUrl = linear.isVerified ? (linear.evidence?.url ?? null) : null;
    const question = clickedText(event.props);

    if (appUrl === null && issueUrl === null && question === null) {
      return next(event);
    }

    const { Box, Button, Link } = $.ui.resolve(event);
    return (
      <Box flexDirection="column">
        {appUrl !== null && (
          <Link key="open-app" href={appUrl}>
            Open app
          </Link>
        )}
        {issueUrl !== null && (
          <Link key="open-issue" href={issueUrl}>
            Open issue in Linear
          </Link>
        )}
        {question !== null && (
          <Button
            key="explain-this"
            onPress={() => {
              // Not awaited: the prompt becomes a turn of its own, and a press must not wait out one.
              $.prompt
                .submit({ text: explainQuestion(question) })
                .catch((error: unknown) => {
                  $.ui.toast(`The question was not sent: ${String(error)}`);
                });
            }}
          >
            Explain this
          </Button>
        )}
      </Box>
    );
  });
}
