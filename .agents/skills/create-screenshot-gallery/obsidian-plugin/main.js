// Narrowleaf screenshots: renders a `screenshot` code block as the image plus three actions.
// The block holds one vault file name, for example:
//
//   ```screenshot
//   NL-15 01 Inbox empty.png
//   ```
//
// Plain JavaScript with no build step, so the create-screenshot-gallery skill can copy it into the vault as it is.
const { Notice, Plugin, TFile } = require("obsidian");
const electron = require("electron");

function addButton(bar, label, action) {
  const button = bar.createEl("button", {
    text: label,
    cls: "narrowleaf-screenshot-button",
  });
  button.type = "button";
  button.addEventListener("click", async () => {
    try {
      await action();
    } catch (error) {
      new Notice(
        `${label} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });
}

function openInCleanShot(fullPath) {
  return electron.shell.openExternal(
    `cleanshot://open-annotate?filepath=${encodeURIComponent(fullPath)}`,
  );
}

function copyImage(fullPath) {
  const image = electron.nativeImage.createFromPath(fullPath);
  if (image.isEmpty())
    throw new Error("the file isn't an image Obsidian can read");
  electron.clipboard.writeImage(image);
  new Notice("Image copied");
}

module.exports = class NarrowleafScreenshots extends Plugin {
  async onload() {
    this.registerMarkdownCodeBlockProcessor(
      "screenshot",
      (source, element, context) => {
        const name = source.trim();
        const file = this.app.metadataCache.getFirstLinkpathDest(
          name,
          context.sourcePath,
        );
        if (!(file instanceof TFile)) {
          element.createEl("p", {
            text: `Screenshot not found: ${name}`,
            cls: "narrowleaf-screenshot-missing",
          });
          return;
        }
        const fullPath = this.app.vault.adapter.getFullPath(file.path);
        const figure = element.createEl("figure", {
          cls: "narrowleaf-screenshot",
        });
        figure.createEl("img", {
          attr: {
            src: this.app.vault.getResourcePath(file),
            alt: file.basename,
          },
        });
        const bar = figure.createDiv({ cls: "narrowleaf-screenshot-actions" });
        addButton(bar, "Open in CleanShot X", () => openInCleanShot(fullPath));
        addButton(bar, "Show in Finder", () =>
          electron.shell.showItemInFolder(fullPath),
        );
        addButton(bar, "Copy image", () => copyImage(fullPath));
      },
    );
  }
};
