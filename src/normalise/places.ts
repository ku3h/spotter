import type { Workplace } from '../types.ts';
import { CA_PROVINCES, CITIES, CITY_ALIASES, COUNTRIES, COUNTRY_CODES, NOT_PLACES, US_STATES } from './places-data.ts';

/**
 * Where a job is, read from the places the board writes. Boards write them every way there is: "San Francisco, CA",
 * "Florham Park - New Jersey - United States", "Remote (United States | Canada)", "bangalore, India", "Hybrid". Each
 * is split into separate places, and each place into city, state or province, and country, read from the right.
 */
export interface Place {
  /** The city as written, when there is one. */
  city: string | null;
  /** A US state or Canadian province as its code ("CA", "ON"), or another country's region as written. */
  region: string | null;
  /** ISO 3166 two-letter code. */
  country: string | null;
  remote: boolean;
}

export interface Where {
  places: Place[];
  /** Remote work is on offer: the board says so, or one of its places does. */
  remote: boolean;
  /** Every country the job is in, as ISO 3166 codes. */
  countries: string[];
  /** What `--where` matches: `c:us` for a country, `r:us-ny` for a state or province, `t:new york` for a city. */
  keys: string[];
}

// Longest first, so "Remote-Friendly" goes as a whole
const REMOTE = /\b(remote-first|remote-friendly|remote|anywhere|work from home|wfh|distributed|telecommute|virtual)\b/i;
const REMOTE_ALL = new RegExp(REMOTE.source, 'gi');

/** Reads a job's places. `country` is the board's own code for it, used when the places don't name one. */
export function where(locations: readonly string[], workplace: Workplace | null, country: string | null): Where {
  const places = locations.flatMap(parseLocation);
  const fallback = country?.trim().toUpperCase() ?? '';
  if (/^[A-Z]{2}$/.test(fallback) && !places.some((p) => p.country)) {
    if (places.length === 0) places.push({ city: null, region: null, country: fallback, remote: false });
    for (const p of places) p.country = fallback;
  }
  const keys = new Set<string>();
  for (const p of places) {
    const c = p.country?.toLowerCase();
    if (c) keys.add(`c:${c}`);
    if (c && p.region && /^[A-Z]{2}$/.test(p.region)) keys.add(`r:${c}-${p.region.toLowerCase()}`);
    if (p.city) keys.add(`t:${cityKey(p.city)}`);
  }
  return {
    places,
    remote: workplace === 'remote' || places.some((p) => p.remote),
    countries: [...new Set(places.flatMap((p) => (p.country ? [p.country] : [])))],
    keys: [...keys],
  };
}

/** One location as a board writes it, which may name several places. */
export function parseLocation(raw: string): Place[] {
  const text = raw.replace(/\bkorea,\s*republic of\b/gi, 'South Korea').replace(/,\s*province of china\b/gi, '');
  return splitTopLevel(text).flatMap((part) => {
    const bracketed = /^(.*?)\(([^)]*)\)(.*)$/.exec(part);
    if (!bracketed) return place(part, false);
    const outside = `${bracketed[1] ?? ''} ${bracketed[3] ?? ''}`;
    const inside = bracketed[2] ?? '';
    const remote = REMOTE.test(outside);
    // "Remote (United States | Canada)", "Hybrid (UK)": the brackets hold the places
    if (tidyAll(outside).length === 0) {
      const inner = inside.split(/[|/;]/).flatMap((piece) => place(piece, remote));
      return inner.length > 0 || !remote ? inner : [{ city: null, region: null, country: null, remote: true }];
    }
    // Otherwise they're a note ("New York, NY (HQ)") or part of a name ("Wernau (Neckar)"): read without them
    return place(`${bracketed[1] ?? ''}${bracketed[3] ?? ''}`, remote || REMOTE.test(inside));
  });
}

/** Splits on | ; " / " and " or " outside brackets: "San Francisco, CA | New York City, NY". */
function splitTopLevel(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i] ?? '';
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    const spaced = raw[i - 1] === ' ' && raw[i + 1] === ' ';
    if (depth === 0 && (c === '|' || c === ';' || (c === '/' && spaced))) {
      parts.push(current);
      current = '';
    } else if (depth === 0 && /^ or $/i.test(raw.slice(i, i + 4))) {
      parts.push(current);
      current = '';
      i += 3;
    } else current += c;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** One place, or a short list of them: "Florham Park - New Jersey - United States", "San Francisco, Seattle". */
function place(text: string, remoteAlready: boolean): Place[] {
  const remote = remoteAlready || REMOTE.test(text);
  // Once each: "New York, New York", "Shanghai, Shanghai, China"
  const pieces = [...new Map(tidyAll(text).map((piece) => [fold(piece), piece])).values()];
  // A list: "San Francisco, Seattle", "US, Canada", "San Francisco, New York, Remote in the US"
  const cities = pieces.filter((p) => knownCity(p)).length;
  const allKnown = pieces.every((p) => knownCity(p) || isCountryWord(p));
  if (pieces.length >= 2 && allKnown && (cities >= 2 || pieces.every(isCountryWord))) {
    return pieces.flatMap((p) => resolve([p], remote));
  }
  return resolve(pieces, remote);
}

/** The pieces of a place, tidied, with remote words and what isn't a place taken out. */
function tidyAll(text: string): string[] {
  return text
    .replace(/:.*$/, '') // "US: Select locations"
    .split(/,|\s[-–—](?=\s|$)|^[-–—]\s/)
    .flatMap((piece) => tidy(piece.replace(REMOTE_ALL, ' ')));
}

function tidy(raw: string): string[] {
  let piece = raw
    .replace(/\s+/g, ' ')
    .replace(/^[-–—\s]+|[-–—\s]+$/g, '')
    .replace(/^in\s+(the\s+)?/i, ''); // "Remote in the US"
  if (!knownCity(piece)) {
    piece = piece
      .replace(/\b(hybrid|on-?site|in-office|office|hq|headquarters)\b/gi, ' ') // "London Office", "US Hybrid"
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^greater\s+/i, '')
      .replace(/\s+(metro(politan)?(\s+area)?|area|region)$/i, '');
  }
  // Office codes ("SF9", "BLR2"), world regions, "& 13 other countries"
  if (!/\p{L}/u.test(piece) || /^[A-Z]{2,4}\d{1,3}$/.test(piece) || NOT_PLACES.has(piece.toLowerCase()) || /^&|\bother (countries|locations|cities|offices)\b/i.test(piece)) {
    return [];
  }
  // "US-NYC", "Canada-Toronto": a country, a dash, then a city
  const prefixed = /^([\p{L}.]+(?: [\p{L}.]+)?)\s*-\s*(.+)$/u.exec(piece);
  if (prefixed?.[1] && prefixed[2] && countryWord(prefixed[1])) return [...tidy(prefixed[2]), prefixed[1]];
  // "Dublin/London", "Berlin and Munich"
  const parts = piece.split(/\/|\s+and\s+|\s+&\s+/i).map((part) => part.trim());
  if (parts.length > 1 && parts.every((part) => knownCity(part) || isCountryWord(part))) return parts;
  return splitTrailingCountry(piece);
}

/** Reads one place's pieces from the right: country, then state or region, then city. */
function resolve(input: readonly string[], remote: boolean): Place[] {
  const pieces = [...input];
  // "Japan, Tokyo": the country written first
  if (pieces.length > 1 && isCountryWord(pieces[0] ?? '') && !isCountryWord(pieces.at(-1) ?? '')) pieces.push(pieces.shift() ?? '');
  let country: string | null = null;
  let region: string | null = null;
  const last = pieces.at(-1);
  if (last !== undefined) {
    const named = COUNTRIES[last.toLowerCase().replace(/^the /, '')];
    if (named) {
      country = named;
      pieces.pop();
    } else if (/^[A-Za-z]{2}$/.test(last) && COUNTRY_CODES.has(last.toUpperCase())) {
      // Two letters: a country code, unless they're also a US state or Canadian province ("Denver, CO") and the
      // city doesn't say otherwise ("Bogotá, CO")
      const code = last.toUpperCase();
      const city = pieces.length > 1 ? knownCity(pieces.slice(0, -1).join(', ')) : undefined;
      if (!regionOf(code, null) || city?.[0] === code) {
        country = code;
        pieces.pop();
      }
    }
  }
  const next = pieces.at(-1);
  if (next !== undefined) {
    const state = regionOf(next, country);
    // A lone "New York" is the city; "New York, NY" and "Ontario" are regions
    if (state && (pieces.length > 1 || !knownCity(next))) {
      region = state.code;
      country ??= state.country;
      pieces.pop();
    } else if (pieces.length > 1 && country && country !== 'US' && country !== 'CA') {
      region = next;
      pieces.pop();
    }
  }
  const city = pieces.length > 0 ? pieces.join(', ') : null;
  const known = city ? knownCity(city) : undefined;
  if (known && (country === null || country === known[0])) {
    country = known[0];
    region ??= known[1] ?? null;
  }
  if (!city && !region && !country && !remote) return [];
  return [{ city, region, country, remote }];
}

/** "CA United States" → "CA", "United States": a country written straight after the state, with no comma. */
function splitTrailingCountry(piece: string): string[] {
  if (COUNTRIES[piece.toLowerCase()] || regionOf(piece, null)) return [piece];
  const words = piece.split(' ');
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
    const head = words.slice(0, -n).join(' ');
    const tail = words.slice(-n).join(' ');
    // Short codes only after a known city: "London UK", but not every name that ends in "Us"
    if (COUNTRIES[tail.toLowerCase()] && (tail.length > 3 || knownCity(head))) return [head, tail];
  }
  return [piece];
}

/** A country by name or code ("United States", "USA", "DE"), or null. */
function countryWord(text: string): string | null {
  const upper = text.trim().toUpperCase();
  return COUNTRIES[text.trim().toLowerCase().replace(/^the /, '')] ?? (/^[A-Z]{2}$/.test(upper) && COUNTRY_CODES.has(upper) ? upper : null);
}

/** A country for certain: two letters that are also a US state or Canadian province ("CO", "IN") don't count. */
function isCountryWord(text: string): boolean {
  const code = countryWord(text);
  return code !== null && !(/^[A-Za-z]{2}$/.test(text.trim()) && regionOf(text, null) && !COUNTRIES[text.trim().toLowerCase()]);
}

/** A US state or Canadian province, by code or name ("NY", "New York", "D.C."). In another country, nothing. */
export function regionOf(text: string, country: string | null): { code: string; country: string } | null {
  const code = text.trim().toUpperCase().replace(/\./g, '');
  const name = text.trim().toLowerCase();
  if (country === null || country === 'US') {
    if (code in US_STATES) return { code, country: 'US' };
    for (const [c, n] of Object.entries(US_STATES)) if (n === name) return { code: c, country: 'US' };
  }
  if (country === null || country === 'CA') {
    if (code in CA_PROVINCES) return { code, country: 'CA' };
    for (const [c, n] of Object.entries(CA_PROVINCES)) if (n === name) return { code: c, country: 'CA' };
  }
  return null;
}

/** Lower case, without accents: "Zürich" and "Zurich" are the same city. */
function fold(text: string): string {
  return text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ');
}

const CITY_INDEX = new Map(Object.entries(CITIES).map(([name, at]) => [fold(name), at]));

function knownCity(text: string): [string, string?] | undefined {
  const folded = fold(text);
  return CITY_INDEX.get(folded) ?? CITY_INDEX.get(folded.replace(/-/g, ' ')); // "New-York"
}

/** A city's search key: lower case, no accents, one name per city ("Bengaluru" → "bangalore"). */
export function cityKey(city: string): string {
  const folded = fold(city);
  return CITY_ALIASES[folded] ?? folded;
}

/**
 * What `--where` should match for what someone typed: a country ("US", "Canada"), a state or province by name
 * ("California", "Ontario"), or a city. "New York" matches the state and the city. Two letters mean a country.
 */
export function whereKeys(input: string): string[] {
  const text = input.trim();
  const upper = text.toUpperCase();
  const country = COUNTRIES[text.toLowerCase().replace(/^the /, '')] ?? (/^[A-Z]{2}$/.test(upper) && COUNTRY_CODES.has(upper) ? upper : null);
  if (country) return [`c:${country.toLowerCase()}`];
  const keys: string[] = [];
  const name = fold(text);
  for (const [code, n] of Object.entries(US_STATES)) if (n === name) keys.push(`r:us-${code.toLowerCase()}`);
  for (const [code, n] of Object.entries(CA_PROVINCES)) if (n === name) keys.push(`r:ca-${code.toLowerCase()}`);
  const city = cityKey(text);
  if (city === 'washington dc') keys.push('r:us-dc');
  keys.push(`t:${city}`);
  return keys;
}
