import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFile } from '../ingest/parse-file.js';
import { toGatewayEvent } from './gateway-events.js';
import type { ReconInput } from './types.js';

/**
 * Builds engine input straight from a folder of CSV exports (and the webhook
 * log, if present), without a database. Used by the CLI and the tests; the
 * API builds the same input from the database.
 */
export function loadInputFromFolder(dir: string): ReconInput {
  const input: ReconInput = {
    orders: [],
    payments: [],
    refunds: [],
    disputes: [],
    settlementLines: [],
    codRemittances: [],
    bankTransactions: [],
    gatewayEvents: [],
  };

  for (const name of readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.csv')).sort()) {
    const parsed = parseFile(name, readFileSync(join(dir, name)));
    if (!parsed.data) throw new Error(`${name}: ${parsed.errors[0]?.message ?? 'could not be read'}`);
    const { data } = parsed;
    // Parsed rows carry the same fields the engine reads (dates are Date objects).
    switch (data.table) {
      case 'order':
        input.orders.push(...(data.rows as unknown as ReconInput['orders']));
        break;
      case 'payment':
        input.payments.push(...(data.rows as unknown as ReconInput['payments']));
        break;
      case 'refund':
        input.refunds.push(...(data.rows as unknown as ReconInput['refunds']));
        break;
      case 'dispute':
        input.disputes.push(...(data.rows as unknown as ReconInput['disputes']));
        break;
      case 'settlementLine':
        input.settlementLines.push(...(data.rows as unknown as ReconInput['settlementLines']));
        break;
      case 'codRemittance':
        input.codRemittances.push(...(data.rows as unknown as ReconInput['codRemittances']));
        break;
      case 'bankTransaction':
        input.bankTransactions.push(...(data.rows as unknown as ReconInput['bankTransactions']));
        break;
    }
  }

  // webhook_events.jsonl: one event per line, fields flattened ({event, at, gateway, payment_id, ...}).
  const log = join(dir, 'webhook_events.jsonl');
  if (existsSync(log)) {
    for (const line of readFileSync(log, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const { event, at, ...data } = JSON.parse(line) as Record<string, unknown>;
      input.gatewayEvents.push(toGatewayEvent(String(event), String(at), data));
    }
  }
  return input;
}
