// Every package name the workspace depends on, so Jev can tell a version bump from a new package.
import { readFileSync } from "node:fs";

const packageFiles = [
  "package.json",
  "applications/web/package.json",
  "packages/domain/package.json",
  "packages/storage/package.json",
  "packages/components/package.json",
];

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

function namesIn(file: string): string[] {
  const root = new URL("../../", import.meta.url);
  try {
    const manifest = JSON.parse(
      readFileSync(new URL(file, root), "utf8"),
    ) as Manifest;
    return [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ];
  } catch {
    return [];
  }
}

export function packagesInUse(): string[] {
  return [...new Set(packageFiles.flatMap(namesIn))].toSorted();
}
