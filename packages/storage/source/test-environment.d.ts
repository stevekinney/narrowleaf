import type { Directory } from "./directory.ts";
import type { MigrationProbe } from "./migration-probe.ts";
import type { OwnerStore } from "./owner-store.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      OWNER_STORE: DurableObjectNamespace<OwnerStore>;
      DIRECTORY: DurableObjectNamespace<Directory>;
      MIGRATION_PROBE: DurableObjectNamespace<MigrationProbe>;
    }
  }
}
