/**
 * The hostile-text fixture (HG-5): every text position of a declaration file
 * (a doc comment, a quoted member name, a string enum value, an export alias,
 * a module specifier, a file name, type text) carries every character that
 * could end a comment, end a string, start code or be read as one of the
 * backend's own markers: LF, CR, CRLF, U+2028, U+2029, `*` `/`, `/` `*`, `'`,
 * `"`, `$`, `\`, a backtick run and the private-use code points. Each position
 * also tries to inject a Dart declaration whose name starts with `injected`.
 *
 * The files are built here, not stored: a file with a lone CR or U+2028 in it
 * is the first thing a checkout, an editor or `autocrlf` would quietly
 * normalise, and some of the file names cannot exist on every platform.
 * Used by the default suite (`test/decl/text-legality.test.ts`, which reads the
 * output as text) and by the Dart gate (`test/dart/dart-gate.test.ts`, which
 * analyzes it and calls the injected names).
 */

const BS = "\\";
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);
/** The backend's markers: import open/sep/close, support open/close, exports open/close. */
export const MARKERS = [0xe000, 0xe001, 0xe002, 0xe003, 0xe004, 0xe010, 0xe011].map((code) =>
  String.fromCharCode(code),
);
const [IMPORT_OPEN, IMPORT_SEP, IMPORT_CLOSE, SUPPORT_OPEN, SUPPORT_CLOSE, EXPORTS_OPEN, EXPORTS_CLOSE] = MARKERS;

export const TERMINATORS: Record<string, string> = { LF: "\n", CR: "\r", CRLF: "\r\n", LS, PS };

/** What the output must never declare: every injected name starts with this. */
export const INJECTED = /injected/i;

/** The text a forged import token would read as `Foo` imported from library 0. */
const FORGED_IMPORT = `${IMPORT_OPEN}0${IMPORT_SEP}injectedPua${IMPORT_CLOSE}`;
const FORGED_SUPPORT = `${SUPPORT_OPEN}0${SUPPORT_CLOSE}`;
const FORGED_EXPORTS = `${EXPORTS_OPEN}EXPORTS${EXPORTS_CLOSE}`;
/** Every marker once, in a row, then the three forgeries. */
const MARKER_TEXT = `${MARKERS.join("")}${FORGED_IMPORT}${FORGED_SUPPORT}${FORGED_EXPORTS}`;

/** Punctuation that ends or opens things in Dart, in one run. */
const PUNCT = `*/ /* ' " $ ${BS} \`\`\` ${BS}${BS} \${x} $x`;
/** The same without the block-comment closer, which would end a JSDoc block in TypeScript itself. */
const DOC_PUNCT = PUNCT.replace("*/", "* /");

/** File names of the HG5-2 matrix: each exports one interface the main file imports. */
export const FILE_NAMES: { name: string; type: string }[] = [
  { name: "it's", type: "Quote" },
  { name: "cost$x", type: "Cost" },
  { name: "a#b", type: "Hash" },
  { name: "a%41b", type: "Percent" },
  { name: "a b", type: "Space" },
  { name: "ü", type: "Umlaut" },
  { name: "a{b}", type: "Braces" },
  { name: "a'b$c#d%e f", type: "Mixed" },
  // Not legal on Windows: left out there.
  ...(process.platform === "win32" ? [] : [{ name: "a?b", type: "Query" }]),
];

/**
 * One `.d.ts` per file name, each exporting its interface and importing the
 * previous file's, so the generated libraries import one another through
 * their special names as well as being imported by `main.d.ts`.
 */
export function fileNameMatrix(): Record<string, string> {
  return Object.fromEntries(
    FILE_NAMES.map(({ name, type }, index) => {
      const previous = FILE_NAMES[index - 1];
      const lines = [
        ...(previous ? [`import { ${previous.type} } from "./${previous.name}";`] : []),
        `export interface ${type} {`,
        `  tag: "${type}";`,
        `  value: number;`,
        `}`,
        ...(previous ? [`export declare function chain${type}(x: ${previous.type}): ${type};`] : []),
        "",
      ];
      return [`${name}.d.ts`, lines.join("\n")];
    }),
  );
}

/** Every file of the hostile fixture: `main.d.ts` imports the matrix and exports the text positions. */
export function hostileFiles(): Record<string, string> {
  const files: Record<string, string> = { ...fileNameMatrix() };

  // 1. Doc comments, one declaration per line terminator. A JSDoc block cannot contain `*/`, so the
  //    block-comment closer is exercised in the type text below.
  const docs = Object.entries(TERMINATORS).map(([label, term]) => {
    const lines = [
      "/**",
      ` * Summary of ${label}.`,
      ` external void injectedDoc${label}();`,
      ` * /* a nested opener, ' " $ ${BS} \`\`\` and ${DOC_PUNCT}`,
      ` * marker text ${MARKER_TEXT} done`,
      ` * {@link injectedLink${label} and ${FORGED_IMPORT}}`,
      " */",
    ];
    return `${lines.join(term)}${term}export declare function documented${label}(): void;`;
  });

  // 2. Quoted and numeric member names (decoded, they hold quotes, dollars, newlines, markers),
  //    in an interface, a class (instance and static), accessors and a type literal. A backslash
  //    before a line terminator is a line continuation: the name's source text then holds the
  //    terminator itself.
  const continuation = (term: string) => `"cont${BS}${term}inued"`;
  const members = [
    `"q'uote": number;`,
    `"d${BS}"q": number;`,
    `"$dollar": number;`,
    `"${BS}${BS}back": number;`,
    `"star*/slash": number;`,
    `"slash/*star": number;`,
    `"\`\`\`ticks": number;`,
    `"nl${BS}ninjectedKey${BS}nexternal void injectedKey();": number;`,
    `"cr${BS}rinjectedKeyCR": number;`,
    `"ls${BS}u2028injectedKeyLS": number;`,
    `"raw${LS}ls": number;`,
    `"raw${PS}ps": number;`,
    `${continuation("\n")}: number;`,
    `${continuation("\r")}: number;`,
    `${continuation("\r\n")}: number;`,
    `"pua${BS}uE000${BS}uE001injectedKeyPua${BS}uE002": number;`,
    `"raw${MARKER_TEXT}": number;`,
    `"hex${BS}x41": number;`,
    // Keys package:js cannot express as an `@JS` name (a dot, a comma, none): read through js_util.
    `"dot.ted": number;`,
    `"com,ma": number;`,
    `"": number;`,
    `"nl.${BS}ninjectedDotted": number;`,
    `0x10: number;`,
    `1e3: number;`,
    `"plain": number;`,
  ];
  const quoted = [
    "export interface Quoted {",
    ...members.map((member) => `  ${member}`),
    "}",
    "export declare const quoted: Quoted;",
    "export declare class QuotedClass {",
    `  "meth'od"(x: number): void;`,
    `  get "get$ter"(): number;`,
    `  set "get$ter"(v: number);`,
    `  static "st${BS}"atic": number;`,
    `  static "s.dotted": number;`,
    `  static "static-method"(): void;`,
    `  "inst.dotted"(x: number): number;`,
    `  "inst${BS}ninjectedMember": number;`,
    "}",
    `export declare const literal: { "lit'${BS}"eral": number; 0x2: string };`,
  ];

  // 3. String enum values and enum member names.
  const enums = [
    "export declare enum Mode {",
    `  "A'q" = "v'1",`,
    `  B = "x${BS}"y",`,
    `  C = "$z",`,
    `  D = "${BS}${BS}back",`,
    `  E = "*/ /*",`,
    `  F = "nl${BS}nexternal void injectedEnum();",`,
    `  G = "ps${PS}ls${LS}end",`,
    `  H = "${MARKER_TEXT}",`,
    `  I = \`tick${BS}\`s\`,`,
    "}",
    // A const enum's values are emitted as Dart constants: its string values are string literals.
    "export declare const enum ConstMode {",
    `  A = "*/",`,
    `  B = 1,`,
    `  "q'${BS}"" = 2,`,
    `  Quote = "q'uote",`,
    `  Double = "d${BS}"q",`,
    `  Dollar = "$dollar and ${BS}${BS}$x and \${x}",`,
    `  Back = "${BS}${BS}",`,
    `  Slash = "/* star */ nested",`,
    `  Newline = "nl${BS}nexternal void injectedConst();${BS}rinjectedConstCR",`,
    `  Separators = "ls${LS}ps${PS}end",`,
    `  Marker = "${MARKER_TEXT}",`,
    `  Tick = \`tick${BS}\`s\`,`,
    "}",
  ];

  // 4. Export aliases (string names) and a namespace re-export from a file whose name is hostile.
  const exportedAs = `alias'q${BS}"d$${BS}${BS}*/ /*${BS}nexternal void injectedAlias();${BS}u2028${MARKER_TEXT}`;
  const aliases = [
    "declare function exported(): void;",
    "declare const exportedValue: number;",
    `export { exported as "${exportedAs}" };`,
    `export { exportedValue as "simple-alias" };`,
    `export * as "ns'q${BS}"$*/ /*${BS}nexternal void injectedNamespace();${BS}r${MARKER_TEXT}" from "./it's";`,
  ];

  // 5. Type text: constraints, degraded types and unresolved references carry their source text
  //    into block comments and doc lines.
  const typeText = [
    `export declare function constrained<T extends "${PUNCT.replace(/"/g, `${BS}"`)}">(x: T): void;`,
    `export type Conditional<T> = T extends string ? "*/ /*" : "${MARKER_TEXT}";`,
    `export declare const unresolved: Missing<"*/ /* ' $ ${BS}${BS}">;`,
    `export declare function unionOf(x: string | number): void;`,
    `export declare function bigger(x: bigint): void;`,
    `export declare function dated(x: Date): void;`,
  ];

  // The imports put real names into the library's import directives; the markers meet them there.
  const imports = FILE_NAMES.map(({ name, type }) => `import { ${type} } from "./${name}";`);
  const uses = FILE_NAMES.map(
    ({ type }) => `export declare function use${type}(x: ${type}): ${type};`,
  );

  files["main.d.ts"] = [
    ...imports,
    "",
    ...docs,
    "",
    ...quoted,
    "",
    ...enums,
    "",
    ...aliases,
    "",
    ...typeText,
    "",
    ...uses,
    "",
  ].join("\n");

  // 6. An ambient module whose specifier is hostile (a script file, so the declaration is not an
  //    augmentation).
  files["ambient.d.ts"] = [
    `declare module "mod'q${BS}"d$${BS}${BS}*/ /*${BS}nexternal void injectedModule();${BS}u2028${MARKER_TEXT}" {`,
    "  export const m: number;",
    "  export function f(): void;",
    "}",
    "",
  ].join("\n");

  return files;
}

/**
 * Dart text with its comments and string literals blanked: what is left is
 * what Dart would read as code. A small scanner, not a parser: line comments,
 * nesting block comments, and single- or double-quoted strings with escapes.
 */
export function codeOnly(dart: string): string {
  let out = "";
  let i = 0;
  while (i < dart.length) {
    const char = dart[i];
    const next = dart[i + 1];
    if (char === "/" && next === "/") {
      while (i < dart.length && dart[i] !== "\n" && dart[i] !== "\r") i++;
    } else if (char === "/" && next === "*") {
      let depth = 1;
      i += 2;
      while (i < dart.length && depth > 0) {
        if (dart[i] === "/" && dart[i + 1] === "*") (depth++, (i += 2));
        else if (dart[i] === "*" && dart[i + 1] === "/") (depth--, (i += 2));
        else i++;
      }
      out += " ";
    } else if (char === '"' || char === "'") {
      i++;
      while (i < dart.length && dart[i] !== char) {
        if (dart[i] === BS) i++;
        if (dart[i] === "\n" || dart[i] === "\r") break;
        i++;
      }
      i++;
      out += `${char}${char}`;
    } else {
      out += char;
      i++;
    }
  }
  return out;
}

/** Identifiers in code position that start with `injected` and are not part of a longer name. */
export function injectedNames(dart: string): string[] {
  return [...codeOnly(dart).matchAll(/(?<![\w$])injected\w*/gi)].map((match) => match[0]);
}
