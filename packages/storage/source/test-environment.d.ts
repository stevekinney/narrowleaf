import type { Directory } from "./directory.ts";
import type { MigrationProbe } from "./migration-probe.ts";
import type { User } from "./user.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      OWNER_STORE: DurableObjectNamespace<User>;
      DIRECTORY: DurableObjectNamespace<Directory>;
      MIGRATION_PROBE: DurableObjectNamespace<MigrationProbe>;
    }
  }
}
