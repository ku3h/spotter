import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADAPTERS } from '../src/boards/index.ts';
import { createHttp } from '../src/net/http.ts';
import type { Ats } from '../src/types.ts';

/**
 * Reads one real board on each system, to catch a system changing its format. Off by default, since it needs the
 * internet and the boards belong to other companies: run it with `SPOTTER_LIVE=1 npm test`.
 */
const BOARDS: [Ats, string][] = [
  ['greenhouse', 'airbnb'],
  ['lever', 'palantir'],
  ['ashby', 'ramp'],
  ['smartrecruiters', 'Ubisoft2'],
  ['workable', 'huggingface'],
  ['recruitee', 'bunq'],
];

describe('live boards', { skip: !process.env.SPOTTER_LIVE && 'set SPOTTER_LIVE=1 to read real boards' }, () => {
  const http = createHttp();
  for (const [ats, token] of BOARDS) {
    it(`${ats}:${token}`, { timeout: 60_000 }, async () => {
      const res = await ADAPTERS[ats].list(http, token, null);
      assert.equal(res.kind, 'ok');
      if (res.kind !== 'ok') return;
      for (const p of res.listing.postings) {
        assert.ok(p.id && p.title && p.url.startsWith('https://'), `a usable posting: ${JSON.stringify(p)}`);
        assert.ok(p.publishedAt === null || !Number.isNaN(Date.parse(p.publishedAt)));
      }
    });
  }
});
