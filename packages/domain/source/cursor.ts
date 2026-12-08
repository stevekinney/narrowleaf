// The only owner of the list cursor format (documentation/decisions/0015-task-list-contract.md).
// Hand-written base64url, so the domain needs no DOM or Node types.
export type Cursor = { timestamp: number; id: string };

const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function toBytes(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0) & 0xff);
}

export function encodeCursor(cursor: Cursor): string {
  const bytes = toBytes(`${String(cursor.timestamp)}:${cursor.id}`);
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    const block = (first << 16) | ((second ?? 0) << 8) | (third ?? 0);
    output += alphabet.charAt((block >> 18) & 63);
    output += alphabet.charAt((block >> 12) & 63);
    if (second !== undefined) output += alphabet.charAt((block >> 6) & 63);
    if (third !== undefined) output += alphabet.charAt(block & 63);
  }
  return output;
}

function decodeText(value: string): string {
  let text = "";
  let block = 0;
  let bits = 0;
  for (const character of value) {
    block = (block << 6) | alphabet.indexOf(character);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      text += String.fromCharCode((block >> bits) & 0xff);
    }
  }
  return text;
}

const decodedShape =
  /^(0|[1-9]\d*):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function decodeCursor(value: unknown): Cursor | null {
  if (typeof value !== "string") return null;
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) return null;
  const match = decodedShape.exec(decodeText(value));
  const timestamp = Number(match?.[1]);
  const id = match?.[2];
  if (id === undefined || !Number.isSafeInteger(timestamp)) return null;
  return { timestamp, id };
}
