import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADAPTERS, parseBoard, type ListResult } from '../src/boards/index.ts';
import { FormatError, str, webUrl } from '../src/boards/read.ts';
import { HttpError, createHttp, type Http, type JsonResponse } from '../src/net/http.ts';
import { normalise } from '../src/normalise/index.ts';
import { printable } from '../src/text.ts';
import type { Ats } from '../src/types.ts';
import { fakeClock, fixture, posting } from './helpers.ts';

/**
 * What a job board, a pasted link or a broken network can throw at Spotter: text built to act on the terminal,
 * answers in shapes no board sends, titles built to make a regular expression slow, and answers far too big.
 * The random tests use a fixed seed, so a failure happens again on every run; SPOTTER_FUZZ=<rounds> runs longer.
 */

const ROUNDS = Number(process.env.SPOTTER_FUZZ ?? 300);

/** A small seeded generator (mulberry32): random enough, and the same every run. */
function seeded(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T;
  return { int, pick };
}
type Random = ReturnType<typeof seeded>;

/** Anything a terminal acts on instead of showing. */
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

const NASTY = [
  '\u001b[2J\u001b[H', // clears the screen
  '\u001b]52;c;aGVsbG8=\u0007', // writes to the clipboard in some terminals (OSC 52)
  '\u001b]8;;https://evil.example/\u0007Apply here\u001b]8;;\u0007', // a link that shows other text (OSC 8)
  '\u009b31m', // CSI in its one-character form
  '\u202etxt.exe', // right-to-left override
  'back\b\b\b\bspace',
  'line\r\nbreak',
  'nul\u0000byte',
  'javascript:alert(1)',
  'file:///etc/passwd',
  '',
  '   ',
  'Software Engineering Intern, Summer 2027',
];

function assertPrintable(text: string | null | undefined, what: string) {
  if (text === null || text === undefined) return;
  assert.ok(!UNPRINTABLE.test(text), `${what} holds ${JSON.stringify(text)}`);
}

describe('text from a board', () => {
  it('loses what a terminal would act on, and keeps the words', () => {
    assert.equal(str('Intern\u001b[2J\u001b[H'), 'Intern[2J[H');
    assert.equal(str('Data \u202eIntern\u202c 2027'), 'Data Intern 2027');
    assert.equal(str('Line\r\nbreak\u0000'), 'Line break');
    assert.equal(str('\u001b\u0007\u009b'), null, 'nothing printable is left');
    for (const text of NASTY) assertPrintable(str(text), 'str');
    for (const text of NASTY) assertPrintable(printable(text), 'printable');
  });

  it('keeps only links people can open', () => {
    assert.equal(webUrl('https://boards.example.test/jobs/1'), 'https://boards.example.test/jobs/1');
    assert.equal(webUrl(' HTTP://Example.TEST/a b '), 'http://example.test/a%20b');
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', '//evil.example/', 'https://', 'mailto:a@b.c', 42, null]) {
      assert.equal(webUrl(bad), null, String(bad));
    }
  });
});

/** Something JSON.parse could hand back, often hostile. */
function hostileValue(random: Random): unknown {
  switch (random.int(9)) {
    case 0:
      return null;
    case 1:
      return random.pick([0, -1, 1e21, -0, 3.5, Number.MAX_SAFE_INTEGER + 2, Infinity]); // JSON.parse('1e400') is Infinity
    case 2:
      return random.pick(NASTY);
    case 3:
      return [random.pick(NASTY), null, 7, { name: random.pick(NASTY) }];
    case 4:
      return { name: random.pick(NASTY), value: random.pick(NASTY), label: random.pick(NASTY) };
    case 5:
      return random.int(2) === 0;
    case 6:
      return `${random.pick(NASTY)} Intern ${random.pick(NASTY)}`;
    case 7:
      return 'x'.repeat(random.int(5000));
    default:
      return {};
  }
}

/** Every place a value sits in a JSON tree, as a way to put something else there. */
function slots(value: unknown, out: ((replacement: unknown) => void)[] = []) {
  if (Array.isArray(value)) {
    value.forEach((item: unknown, i) => {
      out.push((replacement) => (value[i] = replacement));
      slots(item, out);
    });
  } else if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const [key, item] of Object.entries(record)) {
      out.push((replacement) => (record[key] = replacement));
      slots(item, out);
    }
  }
  return out;
}

/** A real answer with one to six of its values swapped for hostile ones. */
function mutated(original: unknown, random: Random): unknown {
  const copy = structuredClone(original);
  const places = slots(copy);
  for (let i = 1 + random.int(6); i > 0 && places.length > 0; i--) random.pick(places)(hostileValue(random));
  return copy;
}

const FIXTURES: Record<Ats, string[]> = {
  greenhouse: ['greenhouse.json'],
  lever: ['lever.json'],
  ashby: ['ashby.json'],
  recruitee: ['recruitee.json'],
  smartrecruiters: ['smartrecruiters-1.json', 'smartrecruiters-2.json'],
  workable: ['workable.json'],
};

/** An `Http` that answers each request with the next of `bodies`, then with the last one again. */
function answering(bodies: unknown[]): Http {
  let i = 0;
  return {
    async getJson(): Promise<JsonResponse> {
      const body = bodies[Math.min(i++, bodies.length - 1)];
      return { status: 200, body, etag: null, bytes: 0, ms: 1, attempts: 1 };
    },
  };
}

describe('every adapter, fed answers no board should send', () => {
  for (const ats of Object.keys(FIXTURES) as Ats[]) {
    it(`${ats}: reads what it can, keeps text printable and links openable, and fails only as a format change`, async () => {
      const random = seeded(ats.length * 7919);
      const originals = FIXTURES[ats].map((name) => fixture(name));
      let read = 0;
      for (let round = 0; round < ROUNDS; round++) {
        const bodies = originals.map((body) => (random.int(4) === 0 ? hostileValue(random) : mutated(body, random)));
        let result: ListResult;
        try {
          result = await ADAPTERS[ats].list(answering(bodies), 'examplelabs', null);
        } catch (err) {
          // A missing list of jobs is a format change, and SmartRecruiters refuses pages that repeat or never end.
          const expected = err instanceof FormatError || (ats === 'smartrecruiters' && /too many to read/.test(String(err)));
          if (!expected) throw new Error(`round ${round}: ${String(err)}`, { cause: err });
          continue;
        }
        if (result.kind !== 'ok') continue;
        read++;
        assertPrintable(result.listing.company, 'the company');
        for (const p of result.listing.postings) {
          for (const [field, value] of Object.entries(p)) {
            if (typeof value === 'string') assertPrintable(value, `${ats} ${field}`);
            if (Array.isArray(value)) for (const v of value) assertPrintable(String(v), `${ats} ${field}`);
          }
          assert.ok(p.id && p.title, 'a posting has an id and a title');
          assert.match(p.url, /^https?:\/\//, `${ats} kept the link ${JSON.stringify(p.url)}`);
        }
      }
      assert.ok(read > ROUNDS / 4, `only ${read} of ${ROUNDS} answers were read at all`);
    });
  }
});

const TITLE_PIECES = ['Intern', 'Internship', 'Summer', 'Fall', 'Winter', 'Spring', '2027', '2026/27', 'Software', 'Engineering',
  'Data', 'Co-op', 'Werkstudent', 'Praktikum', 'Stage', 'New Grad', '(', ')', '[', ']', '-', '–', '/', '&', ',', ' ', '  ', '.', 'II',
  'Remote', 'New York, NY', 'São Paulo', 'München', 'US', 'EMEA', 'Hybrid', 'x'.repeat(50)];

describe('reading titles and places', () => {
  it('stays quick however a title is built', () => {
    const random = seeded(42);
    const now = '2026-12-24T00:00:00.000Z';
    const built = Array.from({ length: ROUNDS }, () => Array.from({ length: 1 + random.int(40) }, () => random.pick(TITLE_PIECES)).join(''));
    // Long runs are what make a backtracking pattern slow, if one can be.
    const long = ['intern '.repeat(20_000), 'a'.repeat(100_000), '('.repeat(50_000), 'summer 2027 '.repeat(5_000), 'New York, '.repeat(10_000),
      '-'.repeat(100_000), 'Intern-'.repeat(15_000), ' '.repeat(100_000) + 'x', 'Software Engineer '.repeat(5_000) + '!'];
    let slowest = 0;
    let slowestTitle = '';
    for (const title of [...built, ...long]) {
      const started = performance.now();
      normalise(posting('1', { title, locations: [title.slice(0, 2000)], department: title.slice(0, 500), employment: title.slice(0, 200) }), now);
      const took = performance.now() - started;
      if (took > slowest) [slowest, slowestTitle] = [took, title];
    }
    assert.ok(slowest < 500, `${Math.round(slowest)} ms for a title of ${slowestTitle.length} characters: ${slowestTitle.slice(0, 60)}`);
  });
});

describe('board names and links', () => {
  it('never fails on what someone might paste, and only names boards each system allows', async () => {
    const random = seeded(7);
    // Mostly the start of a real board name or link, then names and pieces that try to break out of it.
    const starts = ['greenhouse:', 'lever:', 'ashby:', 'workable:', 'recruitee:', 'smartrecruiters:', 'https://boards.greenhouse.io/',
      'boards.greenhouse.io/embed/job_board?for=', 'https://jobs.lever.co/', 'jobs.ashbyhq.com/', 'https://apply.workable.com/',
      'https://api.lever.co/v0/postings/', 'https://boards-api.greenhouse.io/v1/boards/', 'http://', '//', ''];
    const pieces = ['airbnb', 'Example Labs', 'acme-co', 'a.b', '..', '../', '%2F', '%2e%2e', '?x=1', '#top', '@evil.example', ':8080',
      '\u0000', '\u001b[2J', ' ', '/', '.recruitee.com', 'evil.example', 'a'.repeat(120), 'ü', '%', '\\', '-', '_'];
    let named = 0;
    for (let round = 0; round < ROUNDS * 3; round++) {
      const text = random.pick(starts) + Array.from({ length: 1 + random.int(3) }, () => random.pick(pieces)).join('');
      const ref = parseBoard(text);
      if (!ref) continue;
      named++;
      const adapter = ADAPTERS[ref.ats];
      assert.match(ref.token, adapter.token, `${JSON.stringify(text)} gave ${ref.ats}:${ref.token}`);
      const asked: string[] = [];
      const http: Http = {
        async getJson(url) {
          asked.push(url);
          return { status: 404, body: null, etag: null, bytes: 0, ms: 1, attempts: 1 };
        },
      };
      await adapter.list(http, ref.token, null);
      for (const url of asked) {
        const parsed = new URL(url);
        assert.equal(parsed.protocol, 'https:', url);
        const official = ['boards-api.greenhouse.io', 'api.lever.co', 'api.ashbyhq.com', 'api.smartrecruiters.com', 'apply.workable.com'];
        assert.ok(official.includes(parsed.hostname) || parsed.hostname === `${ref.token}.recruitee.com`, `${text} sent a request to ${url}`);
        assert.ok(!parsed.pathname.split('/').some((part) => part === '..' || part === '.'), `${text} made the path ${parsed.pathname}`);
      }
    }
    assert.ok(named > ROUNDS / 10, `only ${named} of ${ROUNDS * 3} named a board, too few to test`);
  });
});

describe('an answer that is not JSON', () => {
  it('is quoted without letting it act on the terminal', async () => {
    const garbled = new Response('\u001b]52;c;aGVsbG8=\u0007\u001b[2J<html>not json</html>', { status: 200 });
    const fetch = (async () => garbled) as typeof globalThis.fetch;
    const http = createHttp({ fetch, clock: fakeClock(), random: () => 1, retries: 0 });
    await assert.rejects(http.getJson('https://boards.example.test/a'), (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.match(err.message, /isn't JSON/);
      assertPrintable(err.message, 'the error');
      return true;
    });
  });
});
