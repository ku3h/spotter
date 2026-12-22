import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Http, JsonResponse } from '../src/net/http.ts';
import type { Clock } from '../src/net/limiter.ts';
import type { Posting } from '../src/types.ts';

/** A clock that only moves when something sleeps, so timing tests are instant and exact. */
export function fakeClock(start = 0): Clock & { sleeps: number[] } {
  let now = start;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => now,
    async sleep(ms: number) {
      sleeps.push(ms);
      now += Math.max(0, ms);
    },
  };
}

export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8'));
}

export function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
}

/** An `Http` that answers from a table of URL → response, and remembers what it was asked. */
export function fakeHttp(routes: Record<string, Partial<JsonResponse> & { body?: unknown }>): Http & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async getJson(url) {
      asked.push(url);
      const route = routes[url];
      if (!route) return { status: 404, body: null, etag: null, bytes: 0, ms: 1, attempts: 1 };
      return { status: 200, etag: null, bytes: JSON.stringify(route.body ?? null).length, ms: 1, attempts: 1, body: null, ...route };
    },
  };
}

/** A posting with every field filled in, for tests that only care about a few of them. */
export function posting(id: string, extra: Partial<Posting> = {}): Posting {
  return {
    id,
    title: `Job ${id}`,
    url: `https://example.test/jobs/${id}`,
    locations: ['New York, NY'],
    workplace: null,
    department: null,
    team: null,
    employment: null,
    level: null,
    country: null,
    publishedAt: null,
    updatedAt: null,
    ...extra,
  };
}
