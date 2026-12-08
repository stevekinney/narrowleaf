import { endToEndStateDirectory } from "./end-to-end-state.ts";

export default function globalSetup(): void {
  console.log(`Narrowleaf end-to-end state: ${endToEndStateDirectory()}`);
}
