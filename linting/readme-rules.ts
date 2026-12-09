// What the README checks look for. The runner is scripts/check-readmes.ts; the pages it keeps
// true are the READMEs beside the routes, the application's components and the shared components.

export type Requirement = {
  /** The exact text the README must contain. */
  text: string;
  /** What the text stands for, for the message. */
  description: string;
};

/** A route as `routes.ts` writes it once React Router has built it. */
export type RouteEntry = {
  file: string;
  path?: string;
  index?: boolean;
  children?: readonly RouteEntry[];
};

type Visit = { entry: RouteEntry; parentPath: string };

function joinPaths(parentPath: string, path: string | undefined): string {
  if (path === undefined) return parentPath;
  return parentPath === "" ? path : `${parentPath}/${path}`;
}

function visitRoutes(
  entries: readonly RouteEntry[],
  parentPath: string,
): Visit[] {
  return entries.flatMap((entry) => {
    const ownPath = joinPaths(parentPath, entry.path);
    return [
      { entry, parentPath: ownPath },
      ...visitRoutes(entry.children ?? [], ownPath),
    ];
  });
}

/** The way the routes README writes a path: `/inbox`, `/`, and `*` for the catch-all. */
function displayPath(path: string): string {
  return path === "*" ? "*" : `/${path}`;
}

function baseName(file: string): string {
  return file.slice(file.lastIndexOf("/") + 1);
}

/** Every route file must have a link, and every URL it answers must be written out. */
export function routeRequirements(
  entries: readonly RouteEntry[],
): Requirement[] {
  return visitRoutes(entries, "").flatMap(({ entry, parentPath }) => {
    const file = baseName(entry.file);
    const requirements: Requirement[] = [
      { text: `](${file})`, description: `The route file ${file}` },
    ];
    if (entry.path !== undefined || entry.index === true) {
      const shown = displayPath(parentPath);
      requirements.push({
        text: `\`${shown}\``,
        description: `The route ${shown}`,
      });
    }
    return requirements;
  });
}

/** A component file is listed when its name is linked. Tests are not components. */
export function componentRequirements(
  fileNames: readonly string[],
): Requirement[] {
  return fileNames
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => ({
      text: `](${name})`,
      description: `The component file ${name}`,
    }));
}

/** An export is documented when its import path and its source file both appear. */
export function exportRequirements(
  packageName: string,
  exportsMap: Readonly<Record<string, string>>,
): Requirement[] {
  return Object.entries(exportsMap).flatMap(([subpath, target]) => {
    const importPath = `${packageName}/${subpath.replace(/^\.\//, "")}`;
    const link = `](${target.replace(/^\.\//, "")})`;
    return [
      { text: `\`${importPath}\``, description: `The import ${importPath}` },
      { text: link, description: `The source file ${target}` },
    ];
  });
}

export function missingRequirements(
  readme: string,
  requirements: readonly Requirement[],
): string[] {
  return requirements
    .filter((requirement) => !readme.includes(requirement.text))
    .map(
      (requirement) =>
        `${requirement.description} is missing: write ${requirement.text}.`,
    );
}

const relativeLink = /\]\(([^)\s]+)\)/g;

function isLocalTarget(target: string): boolean {
  return !target.startsWith("#") && !/^[a-z][a-z0-9+.-]*:/i.test(target);
}

function withoutFragment(target: string): string {
  return target.replace(/[#?].*$/, "");
}

/** The relative links whose files are gone, so a deleted file can't stay in a table. */
export function brokenLinks(
  readme: string,
  readmeDirectory: string,
  exists: (path: string) => boolean,
): string[] {
  const targets = [...readme.matchAll(relativeLink)]
    .map((match) => match[1] ?? "")
    .filter(isLocalTarget)
    .map(withoutFragment)
    .filter((target) => target !== "");
  const unique = [...new Set(targets)];
  return unique
    .filter((target) => !exists(`${readmeDirectory}/${target}`))
    .map((target) => `The link to ${target} points at nothing.`);
}

const importPattern = /`(@narrowleaf\/components\/[a-z0-9-]+)`/g;

/** Imports the README tells people to use that the package no longer exports. */
export function unknownImports(
  readme: string,
  packageName: string,
  exportsMap: Readonly<Record<string, string>>,
): string[] {
  const known = new Set(
    Object.keys(exportsMap).map(
      (subpath) => `${packageName}/${subpath.replace(/^\.\//, "")}`,
    ),
  );
  const mentioned = [...readme.matchAll(importPattern)].map(
    (match) => match[1] ?? "",
  );
  return [...new Set(mentioned)]
    .filter((importPath) => !known.has(importPath))
    .map((importPath) => `The import ${importPath} is not exported.`);
}
