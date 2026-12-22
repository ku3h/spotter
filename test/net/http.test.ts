import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError, createHttp, retryAfter, type HttpOptions } from '../../src/net/http.ts';
import { fakeClock, jsonResponse } from '../helpers.ts';

type Step = Response | Error | (() => Response);

/** A fetch that plays back a script of answers and records every request. */
function scripted(steps: Step[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: { ...(init?.headers as Record<string, string>) } });
    const step = steps.shift();
    if (!step) throw new Error('the test ran out of scripted answers');
    if (step instanceof Error) throw step;
    return typeof step === 'function' ? step() : step;
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

function client(steps: Step[], options: HttpOptions = {}) {
  const clock = fakeClock();
  const { fetch, calls } = scripted(steps);
  // random() = 1 makes the jittered backoff its maximum, so waits are predictable: 500, 1000, 2000 ms.
  const http = createHttp({ fetch, clock, random: () => 1, ratePerHost: 1000, burstPerHost: 1000, ...options });
  return { http, calls, clock };
}

const URL_A = 'https://boards.example.test/v1/a';

describe('createHttp', () => {
  it('returns parsed JSON with its ETag, size and cost', async () => {
    const { http, calls } = client([jsonResponse({ ok: 1 }, { headers: { etag: '"v1"' } })]);
    const res = await http.getJson(URL_A);
    assert.deepEqual(res.body, { ok: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.etag, '"v1"');
    assert.equal(res.bytes, 8);
    assert.equal(res.attempts, 1);
    assert.equal(calls[0]?.headers['user-agent'], 'spotter/0.1');
    assert.equal(calls[0]?.headers.accept, 'application/json');
    assert.equal(calls[0]?.headers['if-none-match'], undefined);
  });

  it('sends the last ETag and reports 304 as unchanged, with no body', async () => {
    const { http, calls } = client([new Response(null, { status: 304, headers: { etag: '"v1"' } })]);
    const res = await http.getJson(URL_A, { etag: '"v1"' });
    assert.equal(calls[0]?.headers['if-none-match'], '"v1"');
    assert.equal(res.status, 304);
    assert.equal(res.body, null);
    assert.equal(res.bytes, 0);
  });

  it('reports 404 as an answer and does not retry it', async () => {
    const { http, calls } = client([new Response('Not found', { status: 404 })]);
    const res = await http.getJson(URL_A);
    assert.equal(res.status, 404);
    assert.equal(res.body, null);
    assert.equal(calls.length, 1);
  });

  it('retries a 503 after a jittered backoff', async () => {
    const { http, clock } = client([new Response('busy', { status: 503 }), jsonResponse([])]);
    const res = await http.getJson(URL_A);
    assert.equal(res.attempts, 2);
    assert.deepEqual(clock.sleeps, [500]);
  });

  it('waits as long as Retry-After asks, when that is longer than the backoff', async () => {
    const { http, clock } = client([new Response('', { status: 429, headers: { 'retry-after': '3' } }), jsonResponse([])]);
    await http.getJson(URL_A);
    assert.deepEqual(clock.sleeps, [3000]);
  });

  it('gives up straight away when Retry-After asks for too long', async () => {
    const { http, calls } = client([new Response('', { status: 429, headers: { 'retry-after': '600' } })]);
    await assert.rejects(http.getJson(URL_A), (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 429);
      assert.match(err.message, /asked to wait 600 s/);
      return true;
    });
    assert.equal(calls.length, 1);
  });

  it('retries network errors with growing waits', async () => {
    const { http, clock } = client([new TypeError('fetch failed'), new TypeError('fetch failed'), jsonResponse({})]);
    const res = await http.getJson(URL_A);
    assert.equal(res.attempts, 3);
    assert.deepEqual(clock.sleeps, [500, 1000]);
  });

  it('stops after the last retry and says why', async () => {
    const fail = () => new Response('', { status: 500 });
    const { http, calls } = client([fail, fail, fail, fail]);
    await assert.rejects(http.getJson(URL_A), { name: 'HttpError', status: 500 });
    assert.equal(calls.length, 4);
  });

  it('keeps the cause of a network failure', async () => {
    const cause = new TypeError('fetch failed');
    const { http } = client([cause], { retries: 0 });
    await assert.rejects(http.getJson(URL_A), (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, null);
      assert.equal(err.cause, cause);
      return true;
    });
  });

  it('does not retry errors that will not go away', async () => {
    const { http, calls } = client([new Response('', { status: 400 })]);
    await assert.rejects(http.getJson(URL_A), { status: 400 });
    assert.equal(calls.length, 1);
  });

  it('fails clearly when the answer is not JSON', async () => {
    const { http } = client([new Response('<html>maintenance</html>', { status: 200 })]);
    await assert.rejects(http.getJson(URL_A), /isn't JSON \(<html>maintenance<\/html>/);
  });

  it('spaces out requests to one host but not across hosts', async () => {
    const { http, clock } = client([jsonResponse(1), jsonResponse(2), jsonResponse(3)], { ratePerHost: 1, burstPerHost: 1 });
    await Promise.all([http.getJson(URL_A), http.getJson('https://other.example.test/b'), http.getJson(URL_A)]);
    assert.deepEqual(clock.sleeps, [1000]);
  });

  it('caps the number of requests in flight', async () => {
    let inFlight = 0;
    let peak = 0;
    const slow = () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      return new Promise<Response>((resolve) =>
        setImmediate(() => {
          inFlight--;
          resolve(jsonResponse({}));
        }),
      );
    };
    const fetch = (() => slow()) as unknown as typeof globalThis.fetch;
    const http = createHttp({ fetch, concurrency: 2, clock: fakeClock() });
    await Promise.all(Array.from({ length: 6 }, (_, i) => http.getJson(`https://h${i}.example.test/`)));
    assert.equal(peak, 2);
  });

  it('can point real addresses somewhere else, for tests', async () => {
    const { http, calls } = client([jsonResponse({})], {
      rewrite: (url) => url.replace('https://', 'http://127.0.0.1:9/'),
    });
    await http.getJson(URL_A);
    assert.equal(calls[0]?.url, 'http://127.0.0.1:9/boards.example.test/v1/a');
  });
});

describe('retryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    assert.equal(retryAfter('120', 0), 120_000);
    const now = Date.parse('2026-12-22T10:00:00Z');
    assert.equal(retryAfter('Tue, 22 Dec 2026 10:00:30 GMT', now), 30_000);
    assert.equal(retryAfter('Tue, 22 Dec 2026 09:00:00 GMT', now), 0);
  });

  it('ignores values it cannot read', () => {
    assert.equal(retryAfter(null, 0), null);
    assert.equal(retryAfter('soon', 0), null);
    assert.equal(retryAfter('-5', 0), null);
  });
});
