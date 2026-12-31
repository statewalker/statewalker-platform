import { type Format, type Params, type TableFile } from "./database.js";
export type Asked =
  | {
      id: number;
      open: {
        files: TableFile[];
        urls: Record<string, string>;
      };
    }
  | {
      id: number;
      query: {
        sql: string;
        rows: number;
        params?: Params;
      };
    }
  | {
      id: number;
      save: {
        sql: string;
        format: Format;
      };
    }
  | {
      stop: true;
    };
export type Told =
  | {
      id: number;
      value: unknown;
    }
  | {
      id: number;
      problem: {
        code: string;
        message: string;
      };
    };
/** What the worker needs of its scope. */
interface Scope {
  onmessage: ((event: { data: Asked }) => void) | null;
  postMessage(told: Told): void;
}
export declare function servePage(scope: Scope): void;
//# sourceMappingURL=page-worker.d.ts.map
