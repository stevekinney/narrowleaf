import { execFileSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { basename, resolve } from "node:path";
import { markDoneChapters } from "./mark-done-review-chapters.ts";

const root = resolve(import.meta.dirname, "..");
const recordings = resolve(root, "tmp/recordings/NL-17");
const screenshots = resolve(root, "tmp/screenshots/NL-17");

const chapters = Object.entries(markDoneChapters).map(([name, chapter]) => ({
  name,
  color: chapter.color,
}));

function chapterTimes(video: string): number[] {
  // Sample the colored swatch on the real recording. This excludes browser startup
  // time and keeps the chapter links tied to the first frame that shows each state.
  const framesPerSecond = 10;
  const samples = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    video,
    "-vf",
    `fps=${String(framesPerSecond)},crop=4:4:14:14,scale=1:1,format=rgb24`,
    "-f",
    "rawvideo",
    "-",
  ]);
  return chapters.map(({ color, name }) => {
    for (let offset = 0; offset + 2 < samples.length; offset += 3) {
      if (
        color.every(
          (value, channel) =>
            Math.abs(value - (samples[offset + channel] ?? 0)) < 32,
        )
      ) {
        return (offset / 3 + 1) / framesPerSecond;
      }
    }
    throw new Error(`The recording has no visible ${name} chapter.`);
  });
}

const output = resolve(recordings, "test-output");
const files = await readdir(output, { recursive: true });
function exactlyOne(name: string): string {
  const matches = files.filter((file) => basename(file) === name);
  const [match] = matches;
  if (!match || matches.length !== 1)
    throw new Error(`Expected one ${name} in the pilot test output.`);
  return resolve(output, match);
}

const video = exactlyOne("video.webm");
const [pending, failed, recovered] = chapterTimes(video);
if (
  pending === undefined ||
  failed === undefined ||
  recovered === undefined ||
  !(pending < failed && failed < recovered)
) {
  throw new Error("The recording chapters are missing or out of order.");
}

const assets = chapters.map(({ name }) => ({
  name,
  source: exactlyOne(`${name}.png`),
}));
const result: unknown = JSON.parse(
  await readFile(resolve(output, ".last-run.json"), "utf8"),
);
if (
  !result ||
  typeof result !== "object" ||
  !("status" in result) ||
  result.status !== "passed"
) {
  throw new Error("The pilot test must pass before rendering the review page.");
}
const revision = (await readFile(exactlyOne("revision.txt"), "utf8")).trim();
if (!/^[0-9a-f]{40}$/.test(revision))
  throw new Error("The pilot did not record a valid commit.");
const page = await readFile(
  resolve(import.meta.dirname, "mark-done-review.html"),
  "utf8",
);

await mkdir(screenshots, { recursive: true });
await copyFile(video, resolve(recordings, "walkthrough.webm"));
for (const { name, source } of assets) {
  await copyFile(source, resolve(screenshots, `${name}.png`));
}
const destination = resolve(screenshots, "index.html");
await writeFile(
  destination,
  page
    .replaceAll("__REVISION__", revision)
    .replaceAll("__PENDING__", String(pending))
    .replaceAll("__FAILED__", String(failed))
    .replaceAll("__RECOVERED__", String(recovered)),
);
console.log(destination);
