import { rupeesToPaise } from '../../common/money.js';
import { parseIsoDate } from '../../common/time.js';
import type { CsvRow } from '../csv.js';
import { required, text } from './row-parser.js';
import type { CodRemittanceRow } from './rows.js';

export function parseCodRemittance(row: CsvRow): CodRemittanceRow {
  return {
    courier: required(row, 'courier', text),
    // AWBs can start with 0, so they stay strings.
    awb: required(row, 'awb', text),
    orderId: required(row, 'order_id', text),
    collectedPaise: required(row, 'cod_collected', rupeesToPaise),
    remittedPaise: required(row, 'remitted_amount', rupeesToPaise),
    remittanceRef: required(row, 'remittance_ref', text),
    remittedOn: required(row, 'remittance_date', parseIsoDate),
  };
}
