// What DuckDB answers (Arrow) as plain JSON values and plain words for their types.

/** An Arrow type, as far as it is read here (apache-arrow's `Type`). */
export interface ArrowType {
  typeId: number;
  scale?: number;
  unit?: number;
  children?: { name: string; type: ArrowType }[] | null;
}

const NAMES: Record<number, string> = {
  2: "number",
  3: "number",
  4: "bytes",
  5: "text",
  6: "true or false",
  7: "number",
  8: "date",
  9: "time",
  10: "date and time",
  11: "interval",
  12: "list",
  13: "record",
  16: "list",
  17: "record",
  19: "bytes",
  20: "text",
};
export const typeName = (type: ArrowType) => NAMES[type.typeId] ?? "other";

/** A whole number as a number, or as its digits where a number would not hold them all. */
const whole = (value: bigint) =>
  value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER
    ? Number(value)
    : value.toString();

/** A decimal: its 128 bits, the lowest first, and how many of its digits are behind the point. */
function decimal(words: Uint32Array, scale: number): number | string {
  let bits = 0n;
  for (let i = words.length - 1; i >= 0; i--) bits = (bits << 32n) | BigInt(words[i] as number);
  const size = BigInt(words.length * 32);
  const value = BigInt.asIntN(Number(size), bits);
  if (!scale) return whole(value);
  const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, "0");
  const text = `${value < 0n ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  // a number that writes the same digits, else the digits
  return digits.length <= 15 ? Number(text) : text;
}

const day = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString() : "");
const clock = (micros: number) => {
  const text = new Date(Math.floor(micros / 1000)).toISOString().slice(11, 23);
  return text.replace(/\.000$/, "");
};

/** `value` of an Arrow column as JSON. */
export function plain(value: unknown, type: ArrowType): unknown {
  if (value === null || value === undefined) return null;
  switch (type.typeId) {
    case 7:
      return decimal(value as Uint32Array, type.scale ?? 0);
    case 8:
      return day(Number(value)).replace(/T.*/, "");
    case 9:
      return clock(Number(value) * ([1e6, 1e3, 1, 1e-3][type.unit ?? 2] as number));
    case 10:
      return day(Number(value))
        .replace("T", " ")
        .replace(/(\.000)?Z$/, "");
    default:
      return json(value);
  }
}

function json(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return whole(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (value instanceof Uint8Array)
    return `\\x${Array.from(value.subarray(0, 64), (b) => b.toString(16).padStart(2, "0")).join("")}${value.length > 64 ? "…" : ""}`;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return value;
  // a list (an Arrow vector), a record or a map (rows), and the parts of an interval
  const { toJSON } = value as { toJSON?: () => unknown };
  const at = ArrayBuffer.isView(value)
    ? Array.from(value as unknown as Iterable<unknown>)
    : typeof toJSON === "function"
      ? toJSON.call(value)
      : value;
  if (Array.isArray(at)) return at.map(json);
  return at && typeof at === "object" && at !== value
    ? Object.fromEntries(Object.entries(at).map(([k, v]) => [k, json(v)]))
    : at === value
      ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, json(v)]))
      : json(at);
}
