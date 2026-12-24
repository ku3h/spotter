/**
 * Which term a job is for: "Summer 2027", "Fall 2026". Read from the title first, then the board's labels and
 * departments ("Summer Internship"). A month counts as the season it starts in: January to April is spring, May to
 * August summer, September to December fall. When an internship names its season but not the year ("Summer
 * Intern"), the year is worked out from when it was posted (the next summer to come) and marked as a guess.
 */
export const SEASONS = ['spring', 'summer', 'fall', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export interface Term {
  season: Season | null;
  year: number | null;
  /** True when the year wasn't written and was worked out from when the job was posted. */
  guessed: boolean;
}

// English, then French, German, Spanish and Portuguese
const SEASON_WORDS: Record<string, Season> = {
  spring: 'spring', summer: 'summer', fall: 'fall', autumn: 'fall', winter: 'winter',
  printemps: 'spring', été: 'summer', automne: 'fall', hiver: 'winter',
  frühling: 'spring', frühjahr: 'spring', sommer: 'summer', herbst: 'fall',
  primavera: 'spring', verano: 'summer', verão: 'summer', otoño: 'fall', invierno: 'winter',
};
const WORD = `(${Object.keys(SEASON_WORDS).join('|')})`;
const START = '(?<![\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';
const YEAR = `(20\\d{2}|['’]\\d{2})`;
const SEASON_THEN_YEAR = new RegExp(`${START}${WORD}${END}[\\s'’/-]*(?:of\\s+)?${YEAR}${END}`, 'iu');
const YEAR_THEN_SEASON = new RegExp(`${START}(20\\d{2})\\s*[-/]?\\s*${WORD}${END}`, 'iu');
// "Spring Boot" is a Java framework, not a season
const SEASON_ALONE = new RegExp(`${START}${WORD}${END}(?!\\s*boot)`, 'iu');
const YEAR_ALONE = /(?<![\p{L}\p{N}])(20\d{2})(?![\p{L}\p{N}])/u;
/** A graduation date is about the student, not the job: "Intern (Grad Year: Spring 2028)", "Class of 2027". */
const GRADUATION = /\b(grad(uation|uating)?(\s+(year|date))?|class of)\b[\s:–-]*([a-zà-ÿ]+\s+)?(20\d{2}|['’]\d{2})/giu;

// English, French and German month names and short forms → the month's number
const MONTHS: Record<string, number> = {};
[
  'january jan janvier januar',
  'february feb février fevrier februar',
  'march mar mars märz',
  'april apr avril',
  'may mai',
  'june jun juin juni',
  'july jul juillet juli',
  'august aug août aout',
  'september sep sept septembre',
  'october oct octobre oktober',
  'november nov novembre',
  'december dec décembre decembre dezember',
].forEach((names, i) => names.split(' ').forEach((name) => (MONTHS[name] = i + 1)));
const MONTH_YEAR = new RegExp(`${START}(${Object.keys(MONTHS).join('|')})\\.?\\s*,?\\s*(20\\d{2})${END}`, 'iu');

/** The last month a job can be posted and still be for that season of the same year. */
const LAST_MONTH_FOR_THIS_YEAR: Record<Season, number> = { winter: 1, spring: 2, summer: 5, fall: 8 };

/**
 * `texts` are the title first, then any other fields that might name a term. `postedAt` is when the job was posted
 * (or first seen), for working out a missing year. `internship` lets a season or a year written on its own count:
 * on other jobs that's too often something else.
 */
export function term(texts: readonly (string | null)[], postedAt: string, internship: boolean): Term {
  const present = texts.flatMap((t) => (t ? [t.replace(GRADUATION, ' ')] : []));
  for (const text of present) {
    const found = written(text);
    if (found) return found;
  }
  if (!internship) return { season: null, year: null, guessed: false };

  const posted = new Date(postedAt);
  const postedYear = Number.isNaN(posted.getTime()) ? null : posted.getUTCFullYear();
  let season: Season | null = null;
  for (const text of present) {
    const alone = SEASON_ALONE.exec(text);
    if (alone) {
      season = seasonOf(alone[1] ?? '');
      break;
    }
  }
  const yearMatch = YEAR_ALONE.exec(present[0] ?? '');
  const year = yearMatch ? Number(yearMatch[1]) : null;
  // A year near when it was posted: further off, the number is more likely part of a name or a code
  const plausible = year !== null && (postedYear === null || (year >= postedYear - 1 && year <= postedYear + 2));
  if (season && plausible) return { season, year, guessed: false };
  if (season) {
    if (postedYear === null) return { season, year: null, guessed: false };
    const sameYear = posted.getUTCMonth() + 1 <= LAST_MONTH_FOR_THIS_YEAR[season];
    return { season, year: sameYear ? postedYear : postedYear + 1, guessed: true };
  }
  if (plausible) return { season: null, year, guessed: false };
  return { season: null, year: null, guessed: false };
}

/** A term written out in full: "Summer 2027", "2027 Summer", "Summer '27", "été 2027", "May 2027". */
function written(text: string): Term | null {
  let found = SEASON_THEN_YEAR.exec(text);
  if (found) return { season: seasonOf(found[1] ?? ''), year: fullYear(found[2] ?? ''), guessed: false };
  found = YEAR_THEN_SEASON.exec(text);
  if (found) return { season: seasonOf(found[2] ?? ''), year: Number(found[1]), guessed: false };
  found = MONTH_YEAR.exec(text);
  if (found) {
    const month = MONTHS[(found[1] ?? '').toLowerCase()] ?? 1;
    return { season: month <= 4 ? 'spring' : month <= 8 ? 'summer' : 'fall', year: Number(found[2]), guessed: false };
  }
  return null;
}

function seasonOf(word: string): Season {
  return SEASON_WORDS[word.toLowerCase()] ?? 'summer';
}

function fullYear(text: string): number {
  const digits = text.replace(/\D/g, '');
  return digits.length === 2 ? 2000 + Number(digits) : Number(digits);
}

/** What someone typed for --season: "summer", "2027", "summer 2027", "fall-26". Null when it isn't one. */
export function parseSeason(input: string): { season: Season | null; year: number | null } | null {
  const text = input.trim().toLowerCase();
  const match = /^(?:([\p{L}]+)[\s/-]*)?(?:(20\d{2}|\d{2}))?$/u.exec(text);
  if (!match || (!match[1] && !match[2])) return null;
  const season = match[1] ? (SEASON_WORDS[match[1]] ?? null) : null;
  if (match[1] && !season) return null;
  const year = match[2] ? fullYear(match[2]) : null;
  return { season, year };
}

/** "Summer 2027", "Summer", "2027", or "" when there's no term. A guessed year isn't shown. */
export function termLabel(t: Pick<Term, 'season' | 'year' | 'guessed'>): string {
  const season = t.season ? t.season.charAt(0).toUpperCase() + t.season.slice(1) : '';
  const year = t.year !== null && !t.guessed ? String(t.year) : '';
  return [season, year].filter(Boolean).join(' ');
}
