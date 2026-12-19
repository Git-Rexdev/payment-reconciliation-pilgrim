import { parse } from 'csv-parse/sync';

export type CsvRow = Record<string, string>;

export interface CsvTable {
  /** Header names, trimmed and lower-cased. */
  headers: string[];
  /** One object per data row, keyed by header. Missing cells are ''. */
  rows: Array<{ line: number; cells: CsvRow }>;
}

interface RecordWithInfo {
  record: string[];
  info: { lines: number };
}

/** Parses CSV text (BOM, CRLF and quoted fields handled) into header-keyed rows with their line numbers. */
export function readCsv(content: Buffer | string): CsvTable {
  const parsed = parse(content, {
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
    info: true,
  }) as unknown as RecordWithInfo[];

  if (parsed.length === 0) return { headers: [], rows: [] };

  const headers = parsed[0].record.map((h) => h.trim().toLowerCase());
  const rows = parsed.slice(1).map(({ record, info }) => ({
    line: info.lines,
    cells: Object.fromEntries(headers.map((header, i) => [header, record[i] ?? ''])),
  }));
  return { headers, rows };
}
