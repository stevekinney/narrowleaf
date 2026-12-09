import type { User } from "@narrowleaf/storage/user";
import { createContext } from "react-router";

export const cloudflareContext = createContext<{
  environment: Env;
  executionContext: ExecutionContext;
}>();

export const requestIdContext = createContext<string>();

export const ownerIdContext = createContext<string | null>(null);

export const userContext = createContext<DurableObjectStub<User> | null>(null);

export const sessionEndedContext = createContext<boolean>(false);
