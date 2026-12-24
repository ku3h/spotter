/**
 * Characters a terminal acts on instead of showing: C0 and C1 control characters, DEL, and the bidirectional
 * embeddings, overrides and isolates that reorder what's shown. Text from a job board can hold any of them, and
 * printed as it is, `ESC [ 2 J` clears the screen, `ESC ] 52` writes to the clipboard in some terminals, and
 * U+202E makes "txt.exe" read as "exe.txt".
 */
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

/** Text that's safe to print on one line: tabs and line breaks become spaces, and the characters above go. */
export function printable(text: string): string {
  return text.replace(/[\t\n\v\f\r]/g, ' ').replace(UNPRINTABLE, '');
}
