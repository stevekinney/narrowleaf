import type { OwnerStore } from "@narrowleaf/storage/owner-store";
import { createContext } from "react-router";

export const cloudflareContext = createContext<{
  environment: Env;
  executionContext: ExecutionContext;
}>();

export const requestIdContext = createContext<string>();

export const ownerIdContext = createContext<string | null>(null);

export const ownerStoreContext =
  createContext<DurableObjectStub<OwnerStore> | null>(null);

export const sessionEndedContext = createContext<boolean>(false);
