/**
 * Small, strict readers for JSON whose shape isn't guaranteed. The job boards' APIs are public but not ours: a
 * field can be missing, null, or a different type tomorrow, and a posting should survive that rather than crash
 * the whole board.
 */

import { printable } from '../text.ts';

export type Json = Record<string, unknown>;

export function obj(value: unknown): Json | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

export function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The answer's list of jobs is missing: the system has changed its format (or sent something else entirely). */
export class FormatError extends Error {
  override name = 'FormatError';
}

/**
 * The list of jobs in an answer: `body[key]`, or the body itself when `key` is null. Unlike `arr`, a missing list is an error: read as "no jobs", a format
 * change would close every posting on the board and then reopen them all once fixed.
 */
export function listOf(body: unknown, key: string | null, what: string): unknown[] {
  const value = key === null ? body : obj(body)?.[key];
  if (Array.isArray(value)) return value;
  const got = key !== null && value === undefined ? describe(body) : describe(value);
  throw new FormatError(`expected a list of ${what}, got ${got}`);
}

function describe(value: unknown): string {
  if (value === undefined) return 'nothing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'object') {
    const keys = Object.keys(value).slice(0, 4).map((key) => printable(key).slice(0, 40));
    return `an object with ${keys.join(', ') || 'no fields'}`;
  }
  return typeof value;
}

/**
 * A non-empty string with its whitespace tidied, or null. Control characters and direction overrides are dropped:
 * a title is shown in a terminal, where they would act instead of showing.
 */
export function str(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return null;
  const tidy = printable(value).replace(/\s+/g, ' ').trim();
  return tidy || null;
}

/** A link people can open: http or https only, so a board can't hand out `javascript:` or `file:` links. */
export function webUrl(value: unknown): string | null {
  const s = str(value);
  if (!s || !/^https?:\/\//i.test(s)) return null;
  try {
    return new URL(s).href;
  } catch {
    return null;
  }
}

/** An id: strings as they are, whole numbers as strings. */
export function id(value: unknown): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  return str(value);
}

/** An ISO 8601 UTC time from an ISO string, a date-only string, "2026-12-15 10:26:39 UTC", or epoch milliseconds. */
export function isoTime(value: unknown): string | null {
  let ms: number;
  if (typeof value === 'number' && Number.isFinite(value)) ms = value;
  else {
    const s = str(value);
    // Board dates all start with the year; Date.parse alone would turn "12" into a day in 2001.
    if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
    const spaced = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?) ?(UTC|Z)$/.exec(s);
    ms = Date.parse(spaced ? `${spaced[1]}T${spaced[2]}Z` : s);
  }
  if (Number.isNaN(ms)) return null;
  const date = new Date(ms);
  return date.getUTCFullYear() >= 1990 && date.getUTCFullYear() <= 2100 ? date.toISOString() : null;
}

/** Joins the non-empty parts with ", " ("Milan, , Italy" from a board becomes "Milan, Italy"). */
export function place(...parts: unknown[]): string | null {
  const kept = parts.map(str).filter((p): p is string => p !== null);
  return kept.length ? kept.join(', ') : null;
}

/** Tidies a place the board wrote as one string, dropping empty parts between commas. */
export function tidyPlace(value: unknown): string | null {
  const s = str(value);
  return s ? place(...s.split(',')) : null;
}

/** Distinct non-empty strings, in order. */
export function distinct(values: (string | null)[]): string[] {
  return [...new Set(values.filter((v): v is string => v !== null))];
}

/** A two-letter country code in capitals, or null. */
export function countryCode(value: unknown): string | null {
  const s = str(value);
  return s && /^[a-z]{2}$/i.test(s) ? s.toUpperCase() : null;
}
