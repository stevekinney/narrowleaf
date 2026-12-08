/**
 * Reads `request.url`, never the `url` argument React Router passes to middleware: that one has
 * `.data` removed.
 */
export function isDataRequest(request: Request): boolean {
  if (new URL(request.url).pathname.endsWith(".data")) return true;
  return (request.headers.get("Accept") ?? "").includes("application/json");
}
