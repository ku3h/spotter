import { ATS_NAMES, type Ats, type BoardRef } from '../types.ts';
import type { Adapter } from './adapter.ts';
import { ashby } from './ashby.ts';
import { greenhouse } from './greenhouse.ts';
import { lever } from './lever.ts';
import { recruitee } from './recruitee.ts';
import { smartrecruiters } from './smartrecruiters.ts';
import { workable } from './workable.ts';

export type { Adapter, ListResult } from './adapter.ts';

export const ADAPTERS: Readonly<Record<Ats, Adapter>> = { greenhouse, lever, ashby, smartrecruiters, workable, recruitee };

export function isAts(value: string): value is Ats {
  return (ATS_NAMES as readonly string[]).includes(value);
}

/** `greenhouse:airbnb`. */
export function boardKey(ref: BoardRef): string {
  return `${ref.ats}:${ref.token}`;
}

/**
 * What to call a board's company: its name when known (Lever and Ashby never say), otherwise its token with each
 * word capitalised ("palantir" → "Palantir"). `spotter add --name` fixes the rest ("Openai" → "OpenAI").
 */
export function displayName(name: string | null, token: string): string {
  return name ?? token.replace(/(^|[-_ ]+)(\p{Ll})/gu, (_, gap: string, letter: string) => `${gap ? ' ' : ''}${letter.toUpperCase()}`);
}

/**
 * Reads a board from `ats:token` or from a link copied off a careers page: a board, one of its jobs, an embed, or
 * the API itself. Returns null when it isn't one Spotter can read.
 */
export function parseBoard(input: string): BoardRef | null {
  const text = input.trim();
  const short = /^([a-z]+):(?!\/\/)(.+)$/i.exec(text);
  if (short?.[1] && short[2]) return checked(short[1].toLowerCase(), short[2]);

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const path = url.pathname.split('/').filter(Boolean).map(decode);
  const sub = (domain: string) => (host.endsWith(`.${domain}`) ? host.slice(0, -domain.length - 1) : null);

  switch (host) {
    case 'boards.greenhouse.io':
    case 'job-boards.greenhouse.io':
      return checked('greenhouse', path[0] === 'embed' ? url.searchParams.get('for') : path[0]);
    case 'boards-api.greenhouse.io':
      return path[1] === 'boards' ? checked('greenhouse', path[2]) : null;
    case 'jobs.lever.co':
      return checked('lever', path[0]);
    case 'api.lever.co':
      return path[1] === 'postings' ? checked('lever', path[2]) : null;
    case 'jobs.ashbyhq.com':
      return checked('ashby', path[0]);
    case 'api.ashbyhq.com':
      return path[1] === 'job-board' ? checked('ashby', path[2]) : null;
    case 'jobs.smartrecruiters.com':
    case 'careers.smartrecruiters.com':
      return checked('smartrecruiters', path[0]);
    case 'api.smartrecruiters.com':
      return path[1] === 'companies' ? checked('smartrecruiters', path[2]) : null;
    case 'apply.workable.com':
      // A job link (/j/CODE) doesn't say which company it belongs to.
      if (path[0] === 'j') return null;
      return checked('workable', path[0] === 'api' ? path[4] : path[0]);
  }
  const workableSub = sub('workable.com');
  if (workableSub && !['apply', 'jobs', 'help', 'resources'].includes(workableSub)) return checked('workable', workableSub);
  const recruiteeSub = sub('recruitee.com');
  if (recruiteeSub && !['app', 'api', 'support', 'blog'].includes(recruiteeSub)) return checked('recruitee', recruiteeSub);
  return null;
}

function checked(ats: string, token: string | null | undefined): BoardRef | null {
  if (!isAts(ats) || !token) return null;
  const clean = token.trim();
  return ADAPTERS[ats].token.test(clean) ? { ats, token: clean } : null;
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
