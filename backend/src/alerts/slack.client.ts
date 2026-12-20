import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import type { SlackMessage } from './slack-messages.js';

export type SlackResult =
  | { ok: true }
  | {
      ok: false;
      /** Worth trying again later (Slack busy or unreachable), or not (Slack refused the request). */
      retry: boolean;
      /** Safe to store and show: never contains the webhook URL, which is a secret. */
      error: string;
      /** How long Slack asked us to wait (429 Retry-After). */
      retryAfterMs?: number;
    };

export const SLACK_TIMEOUT_MS = 10_000;

function retryAfterMs(header: string | null): number | undefined {
  const seconds = Number(header);
  return header && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/**
 * Posts one message to a Slack incoming webhook and sorts the outcome into
 * sent, try again, or give up. Slack answers 200 "ok" on success, 429 with
 * Retry-After when we post too fast, 5xx when it's having trouble, and 4xx
 * (invalid_payload, invalid_token, no_service, channel_is_archived) when
 * retrying can't help.
 */
export async function postToSlack(
  url: string,
  message: SlackMessage,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = SLACK_TIMEOUT_MS,
): Promise<SlackResult> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const e = err as Error & { cause?: { code?: string } };
    const why = e.name === 'TimeoutError' ? `no answer within ${timeoutMs / 1000} s` : (e.cause?.code ?? e.name);
    return { ok: false, retry: true, error: `Couldn’t reach Slack (${why})` };
  }

  if (res.ok) return { ok: true };
  const body = (await res.text().catch(() => '')).trim().slice(0, 200);
  const error = `Slack answered ${res.status}${body ? ` ${body}` : ''}`;
  if (res.status === 429) return { ok: false, retry: true, error, retryAfterMs: retryAfterMs(res.headers.get('retry-after')) };
  if (res.status >= 500) return { ok: false, retry: true, error };
  return { ok: false, retry: false, error };
}

@Injectable()
export class SlackClient {
  private readonly url: string | undefined;

  constructor(config: ConfigService<Env, true>) {
    this.url = config.get('SLACK_WEBHOOK_URL', { infer: true });
  }

  get configured(): boolean {
    return this.url !== undefined;
  }

  send(message: SlackMessage): Promise<SlackResult> {
    if (!this.url) return Promise.resolve({ ok: false, retry: false, error: 'SLACK_WEBHOOK_URL is not set' });
    return postToSlack(this.url, message);
  }
}
