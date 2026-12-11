// The session theme, drawn from the web app's own stylesheet (applications/web/application/
// application.css): its neutrals sit at hue 268, its `success` role is a leaf green and its
// `primary` is an indigo. The green is the accent and nothing else is loud.
import type { EngineInterface, ThemeSetArgs } from "claude-code";

import { makeColors } from "./make-colors.js";

// Each value is the stylesheet's oklch role converted to six-digit hex.
const { theme, problems } = makeColors({
  label: "Narrowleaf",
  roles: {
    accent: "#008748", // --success, light
    success: "#008748",
    danger: "#b4052a", // --destructive
    warning: "#e18900", // --warning
    pro: "#180ab8", // --primary
  },
  light: {
    gray: {
      anchors: {
        "surface-0": "#f1f5ff", // --muted
        "surface-1": "#ffffff", // --card
        "surface-2": "#ffffff",
        "text-primary": "#070a12", // --foreground
        "text-secondary": "#121722",
        "text-muted": "#4b5264", // --muted-foreground
      },
    },
  },
  dark: {
    roles: {
      accent: "#00a157", // --success, dark
      success: "#00a157",
      danger: "#ffa4a2",
      pro: "#789bff",
    },
    gray: {
      anchors: {
        "surface-0": "#070a12", // --background
        "surface-1": "#121722", // --card
        "surface-2": "#191e2a",
        "surface-3": "#202634", // --muted
        "text-primary": "#f8faff", // --foreground
        "text-secondary": "#d2d7e5",
        "text-muted": "#99a1b4", // --muted-foreground
      },
    },
  },
});

// No `overrideColorScheme`: the look serves both modes, so the app's own light or dark choice stands.
const look: ThemeSetArgs = { colors: theme };

/** Lines that would stop Desktop painting the theme; empty when it will paint. */
export const unpaintedProblems = problems.filter((line) =>
  line.startsWith("Desktop won't paint"),
);

/** Sets the look. Called from the mod's one session.start hook: an event takes one unmatched hook. */
export async function applyTheme($: EngineInterface): Promise<void> {
  try {
    const set = await $.theme.set(look);
    // A terminal or editor draws no look; the reason is only worth a quiet status.
    if (!set.isDrawn) $.ui.status(set.reason);
  } catch (error) {
    $.ui.log(`The Narrowleaf theme was not set: ${String(error)}`);
  }
}
