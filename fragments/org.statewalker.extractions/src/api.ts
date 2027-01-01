// What an extraction is asked for, and what it gives: the definition file (`*.extraction.json`), and
// the rows with the words behind each value.

import type { ModelUse } from "@statewalker/system.agents/api";

export const ID = "org.statewalker.extractions";

/** How a definition's file is named. */
export const SUFFIX = ".extraction.json";

export const FIELD_TYPES = [
  "text",
  "integer",
  "decimal",
  "boolean",
  "date",
  "datetime",
  "choice",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** One thing to find, a column of the table. */
export interface Field {
  /** The column: letters without accents, digits and "_", a letter first. */
  name: string;
  type: FieldType;
  /** What is expected: the model reads it. */
  description?: string;
  /** What a choice chooses from. */
  options?: string[];
  /** A value as it should look. */
  example?: string;
  /** A row without it is reported. */
  required?: boolean;
  /** What a number counts: "EUR", "days". */
  unit?: string;
  minimum?: number;
  maximum?: number;
  /** Of a decimal: how many digits stand after the point (2 when absent). */
  digits?: number;
  /** Any number of values instead of one. Not of a boolean. */
  list?: boolean;
}

export interface Table {
  /** What one row is. Without it, a document gives one row. */
  each?: string;
  fields: Field[];
}
export type Tables = Record<string, Table>;

export interface Definition {
  title?: string;
  /** The documents, as a collection names them: `<project>/<path>`, with masks, "!" first leaves out. */
  files: string[];
  /** Told to the model once, for all fields: the domain, the units, what to assume. */
  about?: string;
  tables: Tables;
}

/** A value as it is kept: a decimal as its digits ("1234.50"), a date and a time in ISO 8601, without
 * a zone. */
export type Value = string | number | boolean;
/** A row: every field of its table, null where the document does not say it. */
export type Row = Record<string, Value | Value[] | null>;

/** The words behind a value; of a list, one for each of its values, in their order. */
export interface Evidence {
  table: string;
  /** The place of the row in its table, from 0. */
  row: number;
  field: string;
  /** As the model copied them. The document holds them. */
  quote: string;
  /** Who gave the value. */
  by: "reader" | "larger";
  /** A "yes" that the larger model confirmed. */
  confirmed?: true;
}

/** Why something is missing:
 * - `wrong`: what was answered did not pass the checks;
 * - `unconfirmed`: the larger model did not confirm a "yes", or gave no answer on it;
 * - `disagree`: parts of the document say different things, and the model chose none;
 * - `required`: the document does not say what is required;
 * - `unread`: the model gave no usable answer for the document, or for a part of it. */
export type ProblemKind = "wrong" | "unconfirmed" | "disagree" | "required" | "unread";
export interface ExtractionProblem {
  kind: ProblemKind;
  table: string;
  row?: number;
  field?: string;
  /** In words, English. */
  message: string;
}

export interface Extracted {
  /** By table; each one asked for is there. */
  tables: Record<string, Row[]>;
  evidence: Evidence[];
  problems: ExtractionProblem[];
  /** What the requests read and wrote, by who was asked. */
  used: { reader: ModelUse; larger: ModelUse };
}
