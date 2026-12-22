import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Semaphore, TokenBucket } from '../../src/net/limiter.ts';
import { fakeClock } from '../helpers.ts';

describe('TokenBucket', () => {
  it('lets a burst through at once, then spaces requests out to the rate', async () => {
    const clock = fakeClock();
    const bucket = new TokenBucket(2, 3, clock);
    await Promise.all([bucket.take(), bucket.take(), bucket.take()]);
    assert.deepEqual(clock.sleeps, []);
    await Promise.all([bucket.take(), bucket.take()]);
    assert.deepEqual(clock.sleeps, [500, 500]);
  });

  it('refills while nobody is asking, but never above the burst', async () => {
    const clock = fakeClock();
    const bucket = new TokenBucket(1, 2, clock);
    await bucket.take();
    await bucket.take();
    await clock.sleep(10_000);
    clock.sleeps.length = 0;
    await Promise.all([bucket.take(), bucket.take(), bucket.take()]);
    assert.deepEqual(clock.sleeps, [1000]);
  });

  it('serves callers in the order they asked', async () => {
    const bucket = new TokenBucket(1, 1, fakeClock());
    const order: number[] = [];
    await Promise.all([1, 2, 3, 4].map((n) => bucket.take().then(() => order.push(n))));
    assert.deepEqual(order, [1, 2, 3, 4]);
  });

  it('refuses settings that would never let anything through', () => {
    assert.throws(() => new TokenBucket(0, 1), RangeError);
    assert.throws(() => new TokenBucket(1, 0.5), RangeError);
  });
});

describe('Semaphore', () => {
  it('never lets more than its size in at once', async () => {
    const slots = new Semaphore(2);
    let inside = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        const release = await slots.acquire();
        inside++;
        peak = Math.max(peak, inside);
        await new Promise((resolve) => setImmediate(resolve));
        inside--;
        release();
      }),
    );
    assert.equal(peak, 2);
  });

  it('ignores a second release of the same slot', async () => {
    const slots = new Semaphore(1);
    const release = await slots.acquire();
    release();
    release();
    const a = await slots.acquire();
    let second = false;
    const waiting = slots.acquire().then((r) => {
      second = true;
      return r;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(second, false, 'a double release must not create an extra slot');
    a();
    (await waiting)();
    assert.equal(second, true);
  });
});
