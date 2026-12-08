export type LogFields = {
  requestId: string;
  status?: number;
  event?: never;
} & Record<string, unknown>;

export function log(event: string, fields: LogFields): void {
  console.log(JSON.stringify({ event, ...fields }));
}
