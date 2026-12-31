export interface Statement {
  sql: string;
  /** The line it starts on, from 1. */
  line: number;
  /** The names it uses as `$name`, each once, as they are first written. */
  names: string[];
}
/** The statements of `text`, without the `;` between them and what is comment alone. */
export declare function statementsOf(text: string): Statement[];
//# sourceMappingURL=statements.d.ts.map
