/** Small formatters for the terminal: times, sizes, durations and columns. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "just now", "12 min ago", "3 h ago", "2 days ago", then a date: "Nov 3" this year, "Nov 3, 2025" before. */
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return '-';
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '-';
  const elapsed = now - then;
  if (elapsed < -MINUTE) return date(then, now);
  if (elapsed < 45_000) return 'just now';
  if (elapsed < HOUR) return `${Math.max(1, Math.round(elapsed / MINUTE))} min ago`;
  if (elapsed < DAY) return `${Math.round(elapsed / HOUR)} h ago`;
  if (elapsed < 7 * DAY) {
    const days = Math.round(elapsed / DAY);
    return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  return date(then, now);
}

function date(ms: number, now: number): string {
  const d = new Date(ms);
  const label = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return d.getUTCFullYear() === new Date(now).getUTCFullYear() ? label : `${label}, ${d.getUTCFullYear()}`;
}

/** 812 B, 9.4 KB, 152 KB, 6.2 MB. */
export function size(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1e6) return `${(bytes / 1e3).toFixed(bytes < 1e4 ? 1 : 0)} KB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** 240 ms, 1.8 s. */
export function duration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** "30m", "12h", "7d", "2w" as milliseconds; null when it isn't one. */
export function parseAge(text: string): number | null {
  const match = /^(\d+(?:\.\d+)?)\s*(m|min|h|d|w)$/i.exec(text.trim());
  if (!match?.[1] || !match[2]) return null;
  const unit = { m: MINUTE, min: MINUTE, h: HOUR, d: DAY, w: 7 * DAY }[match[2].toLowerCase() as 'm' | 'min' | 'h' | 'd' | 'w'];
  const ms = Number(match[1]) * unit;
  return ms > 0 ? ms : null;
}

/** Cuts text to a width, ending with an ellipsis when it had to cut. */
export function fit(text: string, width: number): string {
  if (width <= 0) return '';
  return text.length <= width ? text : `${text.slice(0, Math.max(0, width - 1)).trimEnd()}…`;
}

/** Lays rows out in columns, each as wide as its widest cell (the last one isn't padded). */
export function columns(rows: string[][], gap = 2): string[] {
  const widths: number[] = [];
  for (const row of rows) row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cell.length)));
  return rows.map((row) =>
    row
      .map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd((widths[i] ?? 0) + gap)))
      .join('')
      .trimEnd(),
  );
}

/** "New York, NY", "New York, NY +2", or "" for none. */
export function places(locations: readonly string[]): string {
  if (locations.length === 0) return '';
  return locations.length === 1 ? (locations[0] ?? '') : `${locations[0]} +${locations.length - 1}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** A system's code as words: "FullTime" → "Full time", "fulltime_permanent" → "Fulltime permanent". */
export function humanize(code: string): string {
  const words = code
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
