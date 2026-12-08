export function developmentUserName(environment: object): string | undefined {
  const value: unknown = Reflect.get(environment, "NARROWLEAF_DEV_USER");
  return typeof value === "string" && value !== "" ? value : undefined;
}
