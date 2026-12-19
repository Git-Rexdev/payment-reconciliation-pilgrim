import type { CsvRow } from '../csv.js';

export interface RowIssue {
  /** Line in the source file (1 is the header), or null for whole-file issues. */
  line: number | null;
  column?: string;
  message: string;
}

/** A problem with one column of one row. The row is rejected. */
export class FieldError extends Error {
  constructor(
    readonly column: string,
    message: string,
  ) {
    super(message);
  }
}

export interface RowContext {
  line: number;
  /** Records something odd about a row that is still imported. */
  warn(message: string, column?: string): void;
}

export type WithSource<T> = T & { sourceLine: number };

export interface ParsedRows<T> {
  rows: Array<WithSource<T>>;
  errors: RowIssue[];
  warnings: RowIssue[];
}

/** Required column: must be non-empty and pass the converter. */
export function required<T>(row: CsvRow, column: string, convert: (value: string) => T): T {
  const value = row[column] ?? '';
  if (value === '') throw new FieldError(column, 'is empty');
  try {
    return convert(value);
  } catch (err) {
    throw new FieldError(column, (err as Error).message);
  }
}

/** Optional column: empty means null. */
export function optional<T>(row: CsvRow, column: string, convert: (value: string) => T): T | null {
  const value = row[column] ?? '';
  if (value === '') return null;
  try {
    return convert(value);
  } catch (err) {
    throw new FieldError(column, (err as Error).message);
  }
}

export const text = (value: string): string => value.trim();

/** Maps a value case-insensitively onto a fixed vocabulary, listing the allowed values when it fails. */
export function oneOf<T>(mapping: Record<string, T>): (value: string) => T {
  return (value) => {
    const key = value.trim().toLowerCase();
    if (!(key in mapping)) {
      throw new Error(`"${value}" is not one of: ${Object.keys(mapping).join(', ')}`);
    }
    return mapping[key];
  };
}

/**
 * Runs a row parser over every row. Rows that throw are rejected with their
 * line number; duplicate keys keep the first row and warn about the rest.
 */
export function parseRows<T>(
  rows: Array<{ line: number; cells: CsvRow }>,
  parseRow: (cells: CsvRow, ctx: RowContext) => T,
  keyOf: (row: T) => string,
  keyLabel: string,
): ParsedRows<T> {
  const result: ParsedRows<T> = { rows: [], errors: [], warnings: [] };
  const seen = new Map<string, number>();

  for (const { line, cells } of rows) {
    const ctx: RowContext = {
      line,
      warn: (message, column) => result.warnings.push({ line, column, message }),
    };
    try {
      const parsed = parseRow(cells, ctx);
      const key = keyOf(parsed);
      const firstLine = seen.get(key);
      if (firstLine !== undefined) {
        result.warnings.push({
          line,
          message: `Duplicate ${keyLabel} ${key} (first seen on line ${firstLine}); this row was skipped`,
        });
        continue;
      }
      seen.set(key, line);
      result.rows.push({ ...parsed, sourceLine: line });
    } catch (err) {
      if (err instanceof FieldError) {
        result.errors.push({ line, column: err.column, message: `${err.column} ${err.message}` });
      } else {
        result.errors.push({ line, message: (err as Error).message });
      }
    }
  }
  return result;
}
