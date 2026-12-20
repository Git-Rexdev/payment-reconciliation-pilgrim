import { formatPaise } from '../common/money.js';
import { ISSUE_TYPES, type ReconException, type Severity } from '../recon/issues.js';

// The Slack messages, as Block Kit payloads for an incoming webhook. `text` is
// what the notification shows; `blocks` is the message itself.

export interface SlackMessage {
  text: string;
  blocks: Array<Record<string, unknown>>;
}

/** Exceptions listed in one message; the rest are a link away. */
export const EXCEPTIONS_LISTED = 10;
const CLEARED_LISTED = 10;
const EXPLANATION_CHARS = 280;
const IDS_LISTED = 10;

/** Slack reads &, < and > as markup, so text from the data has them escaped. */
export function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function link(url: string | undefined, label: string): string {
  return url ? `<${url}|${escapeText(label)}>` : escapeText(label);
}

const section = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text } });
const context = (text: string) => ({ type: 'context', elements: [{ type: 'mrkdwn', text }] });
const header = (text: string) => ({ type: 'header', text: { type: 'plain_text', text: truncate(text, 150) } });

/** "2026-11" → "November 2026" */
export function monthName(label: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${label}-01T00:00:00Z`),
  );
}

const SEVERITY_NAME: Record<Severity, string> = { high: 'High', medium: 'Medium', low: 'Low' };

/** An alerted exception that newer data has explained: what's kept of it once it's gone from the results. */
export interface ClearedException {
  type: string;
  orderId: string | null;
  reference: string | null;
  amountPaise: number;
}

export interface ExceptionChanges {
  periodLabel: string;
  /** New since the last alert (or back after clearing), in priority order. */
  raised: ReconException[];
  cleared: ClearedException[];
  /** Exceptions open for the month now. */
  openCount: number;
}

function about(orderId: string | null, reference: string | null, dashboardUrl: string | undefined): string {
  const order = orderId ? link(dashboardUrl && `${dashboardUrl}/orders/${encodeURIComponent(orderId)}`, orderId) : null;
  return [order, reference && reference !== orderId ? escapeText(reference) : null].filter(Boolean).join(' · ');
}

/**
 * What changed in a month's exception list: the new ones (totals, the most
 * urgent few with their explanation) and the ones newer data has cleared.
 */
export function exceptionsChangedMessage(changes: ExceptionChanges, dashboardUrl?: string): SlackMessage {
  const { periodLabel, raised, cleared, openCount } = changes;
  const month = monthName(periodLabel);
  const raisedTotal = raised.reduce((sum, e) => sum + e.amountPaise, 0);
  const clearedTotal = cleared.reduce((sum, e) => sum + e.amountPaise, 0);
  const listUrl = dashboardUrl && `${dashboardUrl}/exceptions?period=${encodeURIComponent(periodLabel)}`;

  // "3 new exceptions", "44 exceptions cleared" or "3 new exceptions, 44 cleared"
  const headline =
    raised.length && cleared.length
      ? `${plural(raised.length, 'new exception')}, ${cleared.length} cleared`
      : raised.length
        ? plural(raised.length, 'new exception')
        : `${plural(cleared.length, 'exception')} cleared`;

  const blocks: SlackMessage['blocks'] = [header(`${headline} · ${month}`)];

  if (raised.length) {
    const bySeverity = (['high', 'medium', 'low'] as const)
      .map((severity) => ({ severity, count: raised.filter((e) => e.severity === severity).length }))
      .filter((s) => s.count > 0)
      .map((s) => `${s.count} ${s.severity}`)
      .join(', ');
    const shown = raised.slice(0, EXCEPTIONS_LISTED);
    blocks.push(section(`*${formatPaise(raisedTotal)}* at stake in new exceptions. Priority: ${bySeverity}.`), { type: 'divider' });
    for (const e of shown) {
      const where = about(e.orderId, e.reference, dashboardUrl);
      blocks.push(
        section(
          `*${escapeText(e.title)}* · ${formatPaise(e.amountPaise)} · ${SEVERITY_NAME[e.severity]}` +
            (where ? `\n${where}` : '') +
            `\n${escapeText(truncate(e.explanation, EXPLANATION_CHARS))}`,
        ),
      );
    }
    if (raised.length > shown.length) blocks.push(context(`Showing the ${shown.length} most urgent of ${raised.length} new.`));
  }

  if (cleared.length) {
    const lines = cleared.slice(0, CLEARED_LISTED).map((c) => {
      const title = (ISSUE_TYPES as Record<string, { title: string }>)[c.type]?.title ?? c.type;
      const where = about(c.orderId, c.reference, dashboardUrl);
      return `• ${escapeText(title)} · ${formatPaise(c.amountPaise)}${where ? ` · ${where}` : ''}`;
    });
    const more = cleared.length > CLEARED_LISTED ? `\n…and ${cleared.length - CLEARED_LISTED} more` : '';
    if (raised.length) blocks.push({ type: 'divider' });
    blocks.push(
      section(
        `*${plural(cleared.length, 'exception')} cleared* by newer data, such as a webhook confirming a payment or a bank credit arriving (${formatPaise(clearedTotal)}):\n${lines.join('\n')}${more}`,
      ),
    );
  }

  const open = `${plural(openCount, 'exception')} open for ${month}.`;
  blocks.push(context(listUrl ? `${open} ${link(listUrl, 'See them on the dashboard')}` : open));

  const text = raised.length
    ? `${month}: ${headline}, ${formatPaise(raisedTotal)} at stake`
    : `${month}: ${headline}, ${plural(openCount, 'exception')} still open`;
  return { text, blocks };
}

export interface RejectionForAlert {
  reason: string;
  claimedEventId: string | null;
}

const REASONS: Record<string, string> = {
  bad_signature: 'Signature didn’t match',
  missing_signature: 'No signature',
  malformed_signature: 'Signature wasn’t a hex HMAC',
  not_json: 'Body wasn’t JSON',
  invalid_body: 'Signed body had no event id',
  event_id_mismatch: 'X-Event-Id didn’t match the signed body',
};

/** A claimed event id is whatever the sender put in a header: shown only as inert code. */
function inertCode(value: string): string {
  return `\`${escapeText(truncate(value.replace(/[`\r\n]/g, ''), 80))}\``;
}

/** Webhook requests turned away, grouped by reason. */
export function rejectionsMessage(rejections: RejectionForAlert[], dashboardUrl?: string): SlackMessage {
  const counts = new Map<string, number>();
  for (const r of rejections) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
  const reasons = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([reason, count]) => `• ${escapeText(REASONS[reason] ?? reason)}: ${count}`)
    .join('\n');

  const ids = [...new Set(rejections.map((r) => r.claimedEventId).filter((id): id is string => !!id))];
  const idLine = ids.length
    ? `Claimed event ${ids.length === 1 ? 'id' : 'ids'}: ${ids.slice(0, IDS_LISTED).map(inertCode).join(', ')}${ids.length > IDS_LISTED ? ` and ${ids.length - IDS_LISTED} more` : ''}`
    : null;

  const count = plural(rejections.length, 'webhook request');
  return {
    text: `${count} turned away: nothing from ${rejections.length === 1 ? 'it' : 'them'} was used`,
    blocks: [
      header(`${count} turned away`),
      section(`Nothing from ${rejections.length === 1 ? 'it' : 'them'} was stored or used in reconciliation.\n${reasons}`),
      ...(idLine ? [section(idLine)] : []),
      context(
        'If these keep coming, someone is sending forged events, or the gateway’s secret no longer matches WEBHOOK_SECRET.' +
          (dashboardUrl ? ` ${link(`${dashboardUrl}/webhooks`, 'Webhooks on the dashboard')}` : ''),
      ),
    ],
  };
}

export function testMessage(dashboardUrl?: string): SlackMessage {
  return {
    text: 'Test message from payment reconciliation: Slack alerts are working',
    blocks: [
      section(
        'Test message from payment reconciliation. Slack alerts are working: new exceptions and rejected webhooks will be posted here.' +
          (dashboardUrl ? `\n${link(dashboardUrl, 'Open the dashboard')}` : ''),
      ),
    ],
  };
}
