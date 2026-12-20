import { postToSlack } from './slack.client.js';

const URL = 'https://hooks.slack.com/services/T000/B000/secret-part';
const message = { text: 'hello', blocks: [] };
const answer = (status: number, body = '', headers: Record<string, string> = {}) =>
  vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status, headers }));

describe('postToSlack', () => {
  it('posts the message as JSON', async () => {
    const fetchImpl = answer(200, 'ok');
    await expect(postToSlack(URL, message, fetchImpl)).resolves.toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(URL);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init?.body as string)).toEqual(message);
  });

  it('retries when Slack is rate limiting, as late as it asks', async () => {
    await expect(postToSlack(URL, message, answer(429, 'rate_limited', { 'Retry-After': '30' }))).resolves.toEqual({
      ok: false,
      retry: true,
      error: 'Slack answered 429 rate_limited',
      retryAfterMs: 30_000,
    });
  });

  it('retries when Slack has a problem of its own', async () => {
    await expect(postToSlack(URL, message, answer(503))).resolves.toMatchObject({ ok: false, retry: true });
  });

  it('gives up when Slack refuses the request: retrying can’t fix it', async () => {
    for (const [status, body] of [
      [400, 'invalid_payload'],
      [403, 'invalid_token'],
      [404, 'no_service'],
      [410, 'channel_is_archived'],
    ] as const) {
      await expect(postToSlack(URL, message, answer(status, body))).resolves.toEqual({
        ok: false,
        retry: false,
        error: `Slack answered ${status} ${body}`,
      });
    }
  });

  it('retries when Slack can’t be reached, without putting the secret URL in the error', async () => {
    const down = vi.fn<typeof fetch>().mockRejectedValue(
      Object.assign(new TypeError(`fetch failed for ${URL}`), { cause: { code: 'ENOTFOUND' } }),
    );
    const result = await postToSlack(URL, message, down);
    expect(result).toEqual({ ok: false, retry: true, error: 'Couldn’t reach Slack (ENOTFOUND)' });
  });

  it('gives up waiting after the timeout and retries later', async () => {
    const hang = vi.fn<typeof fetch>((_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))),
    );
    await expect(postToSlack(URL, message, hang, 20)).resolves.toEqual({
      ok: false,
      retry: true,
      error: 'Couldn’t reach Slack (no answer within 0.02 s)',
    });
  });
});
