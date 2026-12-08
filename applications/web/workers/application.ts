import {
  createRequestHandler,
  RouterContextProvider,
  type ServerBuild,
} from "react-router";
import { cloudflareContext } from "../application/library/context.ts";

const handleRequest = createRequestHandler(
  () => import("virtual:react-router/server-build") as Promise<ServerBuild>,
  import.meta.env.MODE,
);

export default {
  fetch(request, environment, executionContext) {
    const context = new RouterContextProvider();
    context.set(cloudflareContext, { environment, executionContext });
    return handleRequest(request, context);
  },
} satisfies ExportedHandler<Env>;
