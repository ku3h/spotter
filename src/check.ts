import { ADAPTERS } from './boards/index.ts';
import type { Http } from './net/http.ts';
import type { Board, Fetched, Store } from './store/store.ts';
import type { Diff } from './track/diff.ts';

export interface Checked {
  /** The board as it is after the fetch was recorded. */
  board: Board;
  fetched: Fetched;
  /** What changed, or null when the fetch got no answer. */
  diff: Diff | null;
  /** True when this was the board's first full listing: everything on it is baseline, not news. */
  firstLook: boolean;
}

/** Fetches one board and records what it found. Never throws for a board's own failure: that's recorded instead. */
export async function checkBoard(store: Store, http: Http, board: Board): Promise<Checked> {
  const started = performance.now();
  let fetched: Fetched;
  try {
    const result = await ADAPTERS[board.ats].list(http, board.token, board.etag);
    fetched = { ...result, ms: performance.now() - started };
  } catch (err) {
    fetched = { kind: 'error', error: reason(err), ms: performance.now() - started, bytes: 0, requests: 1 };
  }
  const firstLook = board.lastOkAt === null && fetched.kind === 'ok';
  const diff = store.recordFetch(board, fetched);
  return { board: store.board(board) ?? board, fetched, diff, firstLook };
}

/**
 * Checks boards side by side. The HTTP client keeps it polite (a rate per host, a cap on requests in flight), so
 * every board can start at once; each result is reported as soon as it's in.
 */
export async function checkBoards(store: Store, http: Http, boards: readonly Board[], onChecked?: (checked: Checked) => void): Promise<Checked[]> {
  return Promise.all(
    boards.map(async (board) => {
      const checked = await checkBoard(store, http, board);
      onChecked?.(checked);
      return checked;
    }),
  );
}

function reason(err: unknown): string {
  if (err instanceof Error) return err.name === 'FormatError' ? `the answer has changed format: ${err.message}` : err.message;
  return String(err);
}
