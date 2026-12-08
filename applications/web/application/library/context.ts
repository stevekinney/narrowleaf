import { createContext } from "react-router";

export const cloudflareContext = createContext<{
  environment: Env;
  executionContext: ExecutionContext;
}>();

export const requestIdContext = createContext<string>();
