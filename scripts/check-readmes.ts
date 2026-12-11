// Fails when a README that indexes the code has drifted from it: a route, a component or an export
// the page doesn't mention, or a link to a file that's gone. The rules are in linting/readme-rules.ts.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  brokenLinks,
  componentRequirements,
  exportRequirements,
  missingRequirements,
  routeRequirements,
  unknownImports,
  type RouteEntry,
} from "../linting/readme-rules.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webApplication = path.join(root, "applications/web/application");
const componentsPackage = path.join(root, "packages/components");

type Report = { readme: string; problems: string[] };

function read(file: string): string {
  return readFileSync(file, "utf8");
}

function relative(file: string): string {
  return path.relative(root, file);
}

function checkRoutes(routes: readonly RouteEntry[]): Report {
  const readmePath = path.join(webApplication, "routes/README.md");
  const readme = read(readmePath);
  return {
    readme: relative(readmePath),
    problems: [
      ...missingRequirements(readme, routeRequirements(routes)),
      ...brokenLinks(readme, path.dirname(readmePath), existsSync),
    ],
  };
}

function checkApplicationComponents(): Report {
  const directory = path.join(webApplication, "components");
  const readmePath = path.join(directory, "README.md");
  const readme = read(readmePath);
  const requirements = componentRequirements(readdirSync(directory));
  return {
    readme: relative(readmePath),
    problems: [
      ...missingRequirements(readme, requirements),
      ...brokenLinks(readme, directory, existsSync),
    ],
  };
}

function checkSharedComponents(): Report {
  const readmePath = path.join(componentsPackage, "README.md");
  const readme = read(readmePath);
  const manifest = JSON.parse(
    read(path.join(componentsPackage, "package.json")),
  ) as { name: string; exports: Record<string, string> };
  return {
    readme: relative(readmePath),
    problems: [
      ...missingRequirements(
        readme,
        exportRequirements(manifest.name, manifest.exports),
      ),
      ...unknownImports(readme, manifest.name, manifest.exports),
      ...brokenLinks(readme, componentsPackage, existsSync),
    ],
  };
}

const routesModule = (await import(path.join(webApplication, "routes.ts"))) as {
  default: readonly RouteEntry[];
};

const reports = [
  checkRoutes(routesModule.default),
  checkApplicationComponents(),
  checkSharedComponents(),
].filter((report) => report.problems.length > 0);

if (reports.length > 0) {
  console.error("These READMEs have drifted from the code they index:\n");
  for (const report of reports) {
    console.error(`  ${report.readme}`);
    for (const problem of report.problems) console.error(`    ${problem}`);
  }
  process.exitCode = 1;
}
