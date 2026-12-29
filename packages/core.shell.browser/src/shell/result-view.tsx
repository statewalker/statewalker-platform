// What a command answered, drawn from its shape alone (core.host's "runtime/result"): the rows of a
// list as a table, an object as its properties, a text as it is. A fragment that wants more
// contributes a view of its command's result (`resultView`).

import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useModel } from "./workbench.js";

type Row = Record<string, unknown>;

/** The rows and columns drawn at most: the rest is counted. */
const MAX_ROWS = 50;
const MAX_COLUMNS = 6;

const isObject = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);

/** `startLine` as "Start line". */
const labelOf = (key: string) => {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
};

/** A value in one line. */
const short = (v: unknown): string =>
  v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

function Rows({ rows, most }: { rows: Row[]; most: number }) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  // what a person reads first: plain values before lists and objects
  const plain = (key: string) => rows.every((row) => typeof row[key] !== "object");
  const columns = [...keys.filter(plain), ...keys.filter((k) => !plain(k))].slice(0, most);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((key) => (
            <TableHead key={key}>{labelOf(key)}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, i) => (
          <TableRow key={`${i}-${short(row[columns[0] ?? ""])}`}>
            {columns.map((key) => (
              <TableCell key={key} className="max-w-64 truncate" title={short(row[key])}>
                {short(row[key])}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** A value as a person reads it: rows as a table, an object as its properties. With `onMore`, the
 * count of what is left out asks for it. */
export function Value({
  value,
  rows = MAX_ROWS,
  columns = MAX_COLUMNS,
  onMore,
}: {
  value: unknown;
  rows?: number;
  columns?: number;
  onMore?: () => void;
}) {
  if (Array.isArray(value)) {
    const shown = value.slice(0, rows);
    const more = value.length - shown.length;
    return (
      <div className="flex min-w-0 flex-col gap-1">
        {!value.length ? (
          <span className="text-muted-foreground">0</span>
        ) : shown.every(isObject) ? (
          <Rows rows={shown} most={columns} />
        ) : (
          <ul className="flex flex-col gap-1">
            {shown.map((item, i) => (
              <li key={`${i}-${short(item)}`} className="break-words">
                {short(item)}
              </li>
            ))}
          </ul>
        )}
        {more > 0 &&
          (onMore ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-start text-muted-foreground"
              onClick={onMore}
            >
              + {more}
            </Button>
          ) : (
            <span className="text-muted-foreground">+ {more}</span>
          ))}
      </div>
    );
  }
  if (isObject(value)) return <Properties of={value} />;
  return <span className="min-w-0 whitespace-pre-wrap break-words">{short(value)}</span>;
}

function Properties({ of }: { of: Row }) {
  const entries = Object.entries(of).filter(([, v]) => v !== undefined && v !== null);
  // an answer of one list is that list
  const [only] = entries;
  if (only && entries.length === 1 && typeof only[1] === "object") return <Value value={only[1]} />;
  return (
    <dl className="flex min-w-0 flex-col gap-2">
      {entries.map(([key, v]) => (
        <div key={key} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{labelOf(key)}</dt>
          <dd className="min-w-0">
            {/* no deeper than one level: what is in it is one line */}
            {isObject(v) ? <span className="break-words">{short(v)}</span> : <Value value={v} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ResultView({ client, surfaceId }: ComponentProps) {
  const { result } = useModel(client, surfaceId);
  return (
    <div className="min-w-0 text-sm">
      <Value value={result} />
    </div>
  );
}
