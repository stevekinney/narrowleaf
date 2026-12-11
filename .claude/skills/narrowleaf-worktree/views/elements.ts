import type { Elements } from "claude-code";

/** The elements every surface here carries, which is all the Details pane draws with. */
export type Ui = Pick<
  Elements["terminal"],
  "Box" | "Text" | "Button" | "Link" | "Input"
>;
