import { printable } from '../text.ts';
import { Semaphore, TokenBucket, realClock, type Clock } from './limiter.ts';

/**
 * The one way Spotter talks to the outside world: JSON over GET, politely. Every request waits for its host's
 * token bucket and a free slot, carries the last ETag when there is one, gives up after a timeout, and is retried
 * only when retrying can help (timeouts, network errors, 429 and 5xx), with exponential backoff and full jitter.
 */

export interface HttpOptions {
  /** Sent with every request. Keep it generic: it shouldn't identify the person running Spotter. */
  userAgent?: string;
  /** Average requests a second to any one host, and how many may go at once after a quiet spell. */
  ratePerHost?: number;
  burstPerHost?: number;
  /** Requests in flight at once, across all hosts. */
  concurrency?: number;
  timeoutMs?: number;
  /** Extra attempts after the first, for failures worth retrying. */
  retries?: number;
  /** The longest `Retry-After` worth waiting for; a board asking for more is left for later. */
  maxRetryAfterMs?: number;
  /**
   * The most bytes an answer may hold, after decompression. The largest real boards send a few megabytes; this
   * stops a broken or hostile one, or a small gzip file that unpacks to gigabytes, from filling the memory.
   */
  maxBytes?: number;
  /** For tests: where requests go and how time passes. */
  fetch?: typeof globalThis.fetch;
  clock?: Clock;
  random?: () => number;
  /** For tests: point a real address at a local server. */
  rewrite?: (url: string) => string;
}

export interface JsonResponse {
  /** 200 (and other 2xx), 304, 404 or 410: anything else either succeeds after retries or throws. */
  status: number;
  /** The parsed JSON for a 2xx, otherwise null. */
  body: unknown;
  etag: string | null;
  /** Size of the body as received (after decompression). */
  bytes: number;
  /** Time from the first attempt to the answer, waiting included. */
  ms: number;
  attempts: number;
}

export interface Http {
  getJson(url: string, options?: { etag?: string | null }): Promise<JsonResponse>;
}

export class HttpError extends Error {
  /** The last HTTP status, or null when no response arrived (network error, timeout). */
  readonly status: number | null;
  readonly url: string;

  constructor(message: string, url: string, status: number | null, options?: ErrorOptions) {
    super(message, options);
    this.name = 'HttpError';
    this.url = url;
    this.status = status;
  }
}

export const DEFAULT_USER_AGENT = 'spotter/0.1';
export const MAX_BYTES = 64 * 1024 * 1024;

/** Worth another try: the request may well succeed in a moment. */
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);
/** Answers rather than failures: the caller decides what they mean (unchanged, or no such board). */
const ANSWERS = new Set([304, 404, 410]);
const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 30_000;

export function createHttp(options: HttpOptions = {}): Http {
  const {
    userAgent = DEFAULT_USER_AGENT,
    ratePerHost = 2,
    burstPerHost = 4,
    concurrency = 8,
    timeoutMs = 20_000,
    retries = 3,
    maxRetryAfterMs = 60_000,
    maxBytes = MAX_BYTES,
    fetch: send = globalThis.fetch,
    clock = realClock,
    random = Math.random,
    rewrite = (url: string) => url,
  } = options;
  const buckets = new Map<string, TokenBucket>();
  const slots = new Semaphore(concurrency);

  const bucketFor = (host: string) => {
    let bucket = buckets.get(host);
    if (!bucket) {
      bucket = new TokenBucket(ratePerHost, burstPerHost, clock);
      buckets.set(host, bucket);
    }
    return bucket;
  };

  /** Full jitter: anywhere from no wait to the exponential step, so retries from many boards don't line up. */
  const backoff = (attempt: number) => random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));

  async function getJson(address: string, { etag = null }: { etag?: string | null } = {}): Promise<JsonResponse> {
    const url = rewrite(address);
    const host = new URL(url).host;
    const started = clock.now();
    const headers: Record<string, string> = { 'user-agent': userAgent, accept: 'application/json' };
    if (etag) headers['if-none-match'] = etag;

    for (let attempt = 1; ; attempt++) {
      await bucketFor(host).take();
      const release = await slots.acquire();
      let wait: number;
      try {
        const res = await send(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
        const status = res.status;
        const answer = res.ok || ANSWERS.has(status);
        if (answer || !RETRYABLE.has(status) || attempt > retries) {
          const raw = await readAtMost(res, maxBytes, address);
          const done = { etag: res.headers.get('etag'), bytes: raw.byteLength, ms: clock.now() - started, attempts: attempt };
          if (res.ok) return { status, body: parseJson(raw, address), ...done };
          if (answer) return { status, body: null, ...done };
          throw new HttpError(`GET ${address}: HTTP ${status}`, address, status);
        }
        await res.body?.cancel();
        const asked = retryAfter(res.headers.get('retry-after'), Date.now());
        if (asked !== null && asked > maxRetryAfterMs) {
          throw new HttpError(`GET ${address}: HTTP ${status}, asked to wait ${Math.round(asked / 1000)} s`, address, status);
        }
        wait = Math.max(asked ?? 0, backoff(attempt));
      } catch (err) {
        if (err instanceof HttpError) throw err;
        if (attempt > retries) {
          const reason = err instanceof Error ? err.message : String(err);
          throw new HttpError(`GET ${address}: ${reason}`, address, null, { cause: err });
        }
        wait = backoff(attempt);
      } finally {
        release();
      }
      await clock.sleep(wait);
    }
  }

  return { getJson };
}

/** The body, read a piece at a time and given up on as soon as it passes `limit` bytes. */
async function readAtMost(res: Response, limit: number, url: string): Promise<Uint8Array> {
  const tooBig = () => new HttpError(`GET ${url}: the answer is bigger than ${Math.round(limit / 1048576)} MB`, url, res.status);
  // Only a hint, since a gzipped answer says its compressed size, but it saves reading what's plainly too big.
  if (Number(res.headers.get('content-length')) > limit) {
    await res.body?.cancel();
    throw tooBig();
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk: Uint8Array = value;
    total += chunk.byteLength;
    if (total > limit) {
      await reader.cancel(); // nothing more is downloaded
      throw tooBig();
    }
    chunks.push(chunk);
  }
  const raw = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    raw.set(chunk, at);
    at += chunk.byteLength;
  }
  return raw;
}

function parseJson(raw: Uint8Array, url: string): unknown {
  const text = new TextDecoder().decode(raw);
  try {
    return JSON.parse(text);
  } catch {
    // The start of what came back, made safe to print: it could hold anything, escape codes included.
    const start = printable(text.slice(0, 60)).replace(/\s+/g, ' ');
    throw new HttpError(`GET ${url}: the answer isn't JSON (${start}...)`, url, 200);
  }
}

/** `Retry-After` as milliseconds from now: either a number of seconds or an HTTP date. */
export function retryAfter(value: string | null, nowMs: number): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  // Otherwise only a real HTTP date counts: Date.parse also accepts loose strings like "-5" (as the year 2001).
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(trimmed)) return null;
  const when = Date.parse(trimmed);
  return Number.isNaN(when) ? null : Math.max(0, when - nowMs);
}
