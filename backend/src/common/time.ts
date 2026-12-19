// Every source file uses a different date format and time zone. These helpers
// turn each into an exact instant (Date) or a calendar date, so the rest of the
// system never guesses. Business days are India time (IST, UTC+05:30).

export const IST_OFFSET = '+05:30';
const IST_OFFSET_MS = 330 * 60 * 1000;

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** A calendar date as a Date at 00:00 UTC (how Postgres DATE columns round-trip). */
function calendarDate(year: number, month: number, day: number, raw: string): Date {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`"${raw}" is not a real date`);
  }
  return date;
}

/** ISO 8601 with an explicit offset or Z, e.g. 2026-11-01T00:01:32+05:30. */
export function parseIsoInstant(value: string): Date {
  const v = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v)) {
    throw new Error(`"${value}" is not an ISO timestamp with a time zone`);
  }
  const date = new Date(v);
  if (Number.isNaN(date.getTime())) throw new Error(`"${value}" is not a valid timestamp`);
  return date;
}

/** Unix seconds (UTC), e.g. 1793489711. */
export function parseUnixSeconds(value: string): Date {
  const v = value.trim();
  if (!/^\d{9,11}$/.test(v)) throw new Error(`"${value}" is not a Unix timestamp in seconds`);
  return new Date(Number(v) * 1000);
}

/** "DD-MM-YYYY HH:MM:SS" in IST, e.g. 01-11-2026 00:23:16. */
export function parseIstDayFirstDateTime(value: string): Date {
  const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`"${value}" is not DD-MM-YYYY HH:MM:SS`);
  const [, dd, mm, yyyy, hh, mi, ss] = m;
  calendarDate(Number(yyyy), Number(mm), Number(dd), value);
  return parseIsoInstant(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}${IST_OFFSET}`);
}

/** "YYYY-MM-DD" → calendar date. */
export function parseIsoDate(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`"${value}" is not YYYY-MM-DD`);
  return calendarDate(Number(m[1]), Number(m[2]), Number(m[3]), value);
}

/** "DD/MM/YYYY" → calendar date. */
export function parseSlashDate(value: string): Date {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!m) throw new Error(`"${value}" is not DD/MM/YYYY`);
  return calendarDate(Number(m[3]), Number(m[2]), Number(m[1]), value);
}

/** "DD-Mon-YYYY" → calendar date, e.g. 02-Nov-2026. */
export function parseBankDate(value: string): Date {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(value.trim());
  const month = m ? MONTHS[m[2].toLowerCase()] : undefined;
  if (!m || !month) throw new Error(`"${value}" is not DD-Mon-YYYY`);
  return calendarDate(Number(m[3]), month, Number(m[1]), value);
}

/** The IST calendar date an instant falls on, as a calendar date. */
export function istDateOf(instant: Date): Date {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

/** Calendar date → "YYYY-MM-DD". */
export function formatDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Adds whole days to a calendar date. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}
