import {
  createRequestHandler,
  RouterContextProvider,
  type ServerBuild,
} from "react-router";
import { cloudflareContext } from "../application/library/context.ts";
import { logRequest } from "../application/library/request-log.ts";

export { Directory } from "@narrowleaf/storage/directory";
// Production registers User. The OwnerStore export retains the local and preview namespaces.
export { User, User as OwnerStore } from "@narrowleaf/storage/user";

const handleRequest = createRequestHandler(
  () => import("virtual:react-router/server-build") as Promise<ServerBuild>,
  import.meta.env.MODE,
);

export default {
  fetch(request, environment, executionContext) {
    const context = new RouterContextProvider();
    context.set(cloudflareContext, { environment, executionContext });
    return logRequest(request, () => handleRequest(request, context));
  },
} satisfies ExportedHandler<Env>;
