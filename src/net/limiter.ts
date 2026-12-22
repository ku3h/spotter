/**
 * Politeness controls for the HTTP client: a token bucket per host, so no site gets more than its share however
 * many boards live on it, and a cap on how many requests are in flight at once.
 */

/** Time, behind an interface so tests can run the limiter on a fake clock. Milliseconds, monotonic. */
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => performance.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms))),
};

/**
 * Allows `rate` requests a second on average, and up to `burst` at once after a quiet spell. Callers are served
 * in the order they asked.
 */
export class TokenBucket {
  readonly rate: number;
  readonly burst: number;
  #clock: Clock;
  #tokens: number;
  #last: number;
  #queue: Promise<void> = Promise.resolve();

  constructor(rate: number, burst: number, clock: Clock = realClock) {
    if (!(rate > 0)) throw new RangeError(`rate must be above 0, got ${rate}`);
    if (!(burst >= 1)) throw new RangeError(`burst must be at least 1, got ${burst}`);
    this.rate = rate;
    this.burst = burst;
    this.#clock = clock;
    this.#tokens = burst;
    this.#last = clock.now();
  }

  /** Resolves when the caller may send its request. */
  take(): Promise<void> {
    const turn = this.#queue.then(() => this.#takeNow());
    this.#queue = turn.catch(() => undefined);
    return turn;
  }

  async #takeNow(): Promise<void> {
    for (;;) {
      const now = this.#clock.now();
      this.#tokens = Math.min(this.burst, this.#tokens + ((now - this.#last) / 1000) * this.rate);
      this.#last = now;
      if (this.#tokens >= 1) {
        this.#tokens -= 1;
        return;
      }
      await this.#clock.sleep(((1 - this.#tokens) / this.rate) * 1000);
    }
  }
}

/** At most `size` holders at once; the rest wait their turn, first come first served. */
export class Semaphore {
  #free: number;
  #waiting: (() => void)[] = [];

  constructor(size: number) {
    if (!(size >= 1)) throw new RangeError(`size must be at least 1, got ${size}`);
    this.#free = size;
  }

  /** Resolves with a function that gives the slot back. Calling it twice is harmless. */
  async acquire(): Promise<() => void> {
    if (this.#free > 0) this.#free--;
    else await new Promise<void>((resolve) => this.#waiting.push(resolve));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free++;
    };
  }
}
