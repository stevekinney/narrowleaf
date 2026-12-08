import { DurableObject } from "cloudflare:workers";

// Test only: an object with no constructor migrations, so each one starts empty.
export class MigrationProbe extends DurableObject {}
