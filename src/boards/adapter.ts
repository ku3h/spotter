import type { Http } from '../net/http.ts';
import type { Ats, BoardListing, Workplace } from '../types.ts';
import { str } from './read.ts';

/** What fetching a board came to. `requests` and `bytes` are its cost, recorded so polling can be tuned. */
export type ListResult =
  | { kind: 'ok'; listing: BoardListing; etag: string | null; bytes: number; requests: number }
  | { kind: 'unchanged'; bytes: number; requests: number }
  | { kind: 'missing'; bytes: number; requests: number };

/** One hiring system: where its boards live and how to read them. */
export interface Adapter {
  readonly ats: Ats;
  /** The system's name, for people. */
  readonly label: string;
  /** Which board names the system allows (they end up in URLs, so nothing else gets through). */
  readonly token: RegExp;
  /** The board's page for people. */
  boardUrl(token: string): string;
  /** Fetches a board's open jobs. Give the ETag from last time to get `unchanged` when nothing has changed. */
  list(http: Http, token: string, etag: string | null): Promise<ListResult>;
}

/** The common case: the whole board in one request, answered with JSON. */
export function singleRequest(spec: {
  ats: Ats;
  label: string;
  token: RegExp;
  boardUrl(token: string): string;
  apiUrl(token: string): string;
  parse(body: unknown, token: string): BoardListing;
}): Adapter {
  return {
    ats: spec.ats,
    label: spec.label,
    token: spec.token,
    boardUrl: spec.boardUrl,
    async list(http, token, etag) {
      const res = await http.getJson(spec.apiUrl(token), { etag });
      const cost = { bytes: res.bytes, requests: res.attempts };
      if (res.status === 304) return { kind: 'unchanged', ...cost };
      if (res.status === 404 || res.status === 410) return { kind: 'missing', ...cost };
      return { kind: 'ok', listing: spec.parse(res.body, token), etag: res.etag, ...cost };
    },
  };
}

/** Board names on most systems: letters, digits, dots, dashes and underscores. */
export const PLAIN_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** "Hybrid", "Remote - US", "On-site", "In office"... as one of three values, or null when it doesn't say. */
export function workplace(value: unknown): Workplace | null {
  const s = str(value)?.toLowerCase();
  if (!s) return null;
  if (/hybrid|flexible/.test(s)) return 'hybrid';
  if (/remote|anywhere|telecommut|work from home|\bwfh\b/.test(s)) return 'remote';
  if (/on[\s-]?site|in[\s-]?office|in[\s-]?person|\boffice\b/.test(s)) return 'onsite';
  return null;
}
