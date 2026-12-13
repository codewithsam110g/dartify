/**
 * The in-band markers the backend writes into a library's text and resolves
 * later (`LibraryPlan.finish`, the barrel pass). They are private-use code
 * points, and the text of a declaration file can contain any code point, so
 * every sink that copies input-derived text into emitted text (`dartString`,
 * the comment renderers in `text.ts`) escapes them first. That is the whole
 * defence: a marker in the library body is always one the backend wrote.
 */

export const IMPORT_OPEN = "\uE000";
export const IMPORT_SEP = "\uE001";
export const IMPORT_CLOSE = "\uE002";
export const SUPPORT_OPEN = "\uE003";
export const SUPPORT_CLOSE = "\uE004";
export const EXPORTS_OPEN = "\uE010";
export const EXPORTS_CLOSE = "\uE011";

/** Where a library's `export` directives go once the barrel pass has decided them. */
export const EXPORTS_MARKER = `${EXPORTS_OPEN}EXPORTS${EXPORTS_CLOSE}`;

export const MARKER_CHARACTERS = [
  IMPORT_OPEN,
  IMPORT_SEP,
  IMPORT_CLOSE,
  SUPPORT_OPEN,
  SUPPORT_CLOSE,
  EXPORTS_OPEN,
  EXPORTS_CLOSE,
];

/** Whether `char` is one of the backend's marker code points. */
export function isMarker(char: string): boolean {
  return MARKER_CHARACTERS.includes(char);
}
