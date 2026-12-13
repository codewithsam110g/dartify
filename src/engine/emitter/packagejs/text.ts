/**
 * Text utilities shared by the package:js backend: Dart string literals,
 * comment rendering, dartdoc code spans and JSDoc conversion.
 *
 * Every piece of input-derived text that the backend writes into a library
 * leaves through one of three functions here: `dartString` (a string
 * literal), `commentLines` (`//` and `///`) or `blockComment` (a block comment). Each
 * one makes the text inert (no input can end a comment early, start code or
 * be read as one of the backend's own markers, `markers.ts`, or draw the
 * analyzer's text-direction warning), so a declaration file can say what it
 * likes and the output only ever shows it.
 */
import { isMarker, MARKER_CHARACTERS } from "./markers";

/**
 * The line terminators TypeScript recognises: LF, CR, CRLF, U+2028 and
 * U+2029. Dart ends a comment only at LF or CR; the larger set is split too,
 * so that no tool reading the output line by line sees a different line than
 * Dart does.
 */
const LINE_TERMINATORS = /\r\n|[\n\r\u2028\u2029]/;
const LINE_TERMINATORS_GLOBAL = new RegExp(LINE_TERMINATORS.source, "g");

/** `\u{1f600}`: the escape Dart reads as that code point, in a string literal. */
function unicodeEscape(code: number): string {
  return `\\u{${code.toString(16)}}`;
}

/**
 * The bidirectional-control code points. Dart's analyzer warns about them in
 * any comment or string literal (`TEXT_DIRECTION_CODE_POINT_IN_*`), because
 * they change how the text reads without changing what it means.
 */
function isBidiControl(code: number): boolean {
  return (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
}

/** The code points no emitted text may contain raw: the backend's markers and the bidi controls. */
function mustEscape(char: string): boolean {
  return isMarker(char) || isBidiControl(char.codePointAt(0)!);
}

/** Fast pre-check for `mustEscape`: every backend marker character plus bidi controls. */
const MUST_ESCAPE_RE = new RegExp(`[${MARKER_CHARACTERS.join("")}\\u202A-\\u202E\\u2066-\\u2069]`);

/** Comment text with `mustEscape` code points spelled `\u{202e}`. */
function escapedForComment(text: string): string {
  if (!MUST_ESCAPE_RE.test(text)) return text;
  let out = "";
  for (const char of text) out += mustEscape(char) ? unicodeEscape(char.codePointAt(0)!) : char;
  return out;
}

/**
 * A Dart string literal for an arbitrary JavaScript string (`E-32`): the
 * result is always one valid token and denotes exactly `value`'s code points.
 * Escapes the backslash, the quote in use, `$` (interpolation), control
 * characters, the line terminators JavaScript has but Dart does not, lone
 * surrogates (which cannot be written to a UTF-8 file), the backend's own
 * marker code points and the bidi controls.
 *
 * `quote` is `'` for the single-quoted spelling of `import` and `export`
 * URIs; every other string is double-quoted.
 */
export function dartString(value: string, quote: '"' | "'" = '"'): string {
  let escaped = "";
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (char === "\\") escaped += "\\\\";
    else if (char === quote) escaped += `\\${quote}`;
    else if (char === "$") escaped += "\\$";
    else if (char === "\n") escaped += "\\n";
    else if (char === "\r") escaped += "\\r";
    else if (char === "\t") escaped += "\\t";
    else if (
      code < 0x20 ||
      code === 0x85 ||
      code === 0x2028 ||
      code === 0x2029 ||
      (code >= 0xd800 && code <= 0xdfff) ||
      mustEscape(char)
    ) {
      escaped += unicodeEscape(code);
    } else escaped += char;
  }
  return `${quote}${escaped}${quote}`;
}

/**
 * `///` or `//` lines for arbitrary text: one line per line of the text (every
 * terminator in `LINE_TERMINATORS` ends one), each prefixed, so nothing in the
 * text can end the comment and leave the rest as code.
 */
export function commentLines(marker: "//" | "///", text: string, indent = ""): string[] {
  return escapedForComment(text)
    .split(LINE_TERMINATORS)
    .map((line) => {
      const body = line.trimEnd();
      return `${indent}${marker}${body ? ` ${body}` : ""}`;
    });
}

/**
 * A one-line `/* … *\/` comment for arbitrary text. Dart nests block
 * comments, so neither `*\/` nor `/*` may survive: a space goes between the
 * two characters wherever either pair meets. Line terminators become spaces,
 * so the comment stays on the line of the code it annotates.
 */
export function blockComment(text: string): string {
  const flat = escapedForComment(text).replace(LINE_TERMINATORS_GLOBAL, " ");
  if (!flat.includes("/*") && !flat.includes("*/")) return `/* ${flat} */`;
  return `/* ${flat.replace(/(?<=\/)(?=\*)|(?<=\*)(?=\/)/g, " ")} */`;
}

/**
 * Wraps text as a dartdoc code span. The fence out-lengths any backtick run
 * inside, and content touching a backtick at either end is padded.
 */
export function codeSpan(text: string): string {
  const runs = [...text.matchAll(/`+/g)].map((match) => match[0].length);
  const fence = "`".repeat(Math.max(0, ...runs) + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

const STRIPPED_TAGS = new Set([
  "param",
  "arg",
  "argument",
  "return",
  "returns",
  "throws",
  "exception",
  "type",
  "typedef",
  "template",
  "typeparam",
  "static",
  "memberof",
  "function",
]);

/**
 * Converts raw TypeScript JSDoc (one or more `/** … *\/` blocks) to `///`
 * lines (js_facade_gen §11, `I-06`). `@param`/`@returns`/`@throws` and type
 * tags are dropped because the Dart signature states them; `{@link x}` and
 * `{@link x text}` become `[x]`. Returns `[]` when nothing remains.
 */
export function dartDocLines(jsDoc: string | undefined, indent = ""): string[] {
  if (!jsDoc) return [];
  const blocks = jsDoc.match(/\/\*\*[\s\S]*?\*\//g) ?? [jsDoc];
  const lines: string[] = [];
  for (const block of blocks) {
    const body = block
      .replace(/^\/\*\*/, "")
      .replace(/\*\/$/, "")
      .split(LINE_TERMINATORS)
      .map((line) => line.replace(/^\s*\*? ?/, ""));
    let skipping = false;
    for (const raw of body) {
      const tag = raw.match(/^\s*@(\w+)/);
      if (tag) skipping = STRIPPED_TAGS.has(tag[1].toLowerCase());
      if (skipping) continue;
      lines.push(
        raw
          .replace(/\{@(?:link|linkcode|linkplain)\s+([^\s}|]+)(?:[\s|][^}]*)?\}/g, "[$1]")
          .replace(/\*\//g, "*\\/")
          // `[new X]` is a deprecated dartdoc reference form.
          .replace(/\[new\s+/g, "[")
          .trimEnd(),
      );
    }
  }
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  const collapsed: string[] = [];
  for (const line of lines) {
    if (line.trim() === "" && collapsed[collapsed.length - 1]?.trim() === "") continue;
    collapsed.push(line);
  }
  // Each line is one line of the doc already (the split above); the renderer
  // still guards the markers and the bidi controls.
  return collapsed.flatMap((line) => commentLines("///", line, indent));
}

/** PascalCase words from arbitrary text, for derived support names. */
export function pascalWords(text: string): string {
  const words = text.match(/[A-Za-z0-9]+/g) ?? [];
  const joined = words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
  const safe = /^[0-9]/.test(joined) ? `T${joined}` : joined;
  return safe.length > 48 ? safe.slice(0, 48) : safe;
}

/** FNV-1a, hex, `length` characters. Stable across runs and platforms. */
export function stableHash(text: string, length = 6): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0").slice(0, length);
}
