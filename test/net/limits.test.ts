import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { HttpError, createHttp } from '../../src/net/http.ts';
import { fakeClock } from '../helpers.ts';

/** A board, broken or hostile, can send far more than any real one. Spotter stops reading at a limit. */

describe('answers that are far too big', () => {
  const client = (fetch: typeof globalThis.fetch, maxBytes: number) =>
    createHttp({ fetch, clock: fakeClock(), random: () => 1, ratePerHost: 1000, burstPerHost: 1000, retries: 0, maxBytes });

  it('stops reading an answer that never ends', async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(256 * 1024).fill(32));
      },
    });
    const http = client((async () => new Response(endless, { status: 200 })) as typeof globalThis.fetch, 1024 * 1024);
    await assert.rejects(http.getJson('https://boards.example.test/a'), (err: unknown) => err instanceof HttpError && /bigger than 1 MB/.test(err.message));
    assert.ok(pulled <= 8, `read ${pulled} pieces of a quarter of a megabyte for an answer capped at one`);
  });

  it('refuses an answer that says up front it is too big', async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(16));
      },
    });
    const response = new Response(body, { status: 200, headers: { 'content-length': String(10 * 1024 * 1024) } });
    const http = client((async () => response) as typeof globalThis.fetch, 1024 * 1024);
    await assert.rejects(http.getJson('https://boards.example.test/a'), /bigger than 1 MB/);
    assert.ok(pulled <= 1, 'nothing read past what the stream had ready');
  });

  it('stops unpacking a small gzip answer that would fill the memory', async () => {
    const bomb = gzipSync(Buffer.alloc(32 * 1024 * 1024)); // 32 MB of zeros, about 32 KB gzipped
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': bomb.length });
      res.end(bomb);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const http = createHttp({ retries: 0, maxBytes: 1024 * 1024 });
      await assert.rejects(http.getJson(`http://127.0.0.1:${address.port}/jobs`), /bigger than 1 MB/);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
