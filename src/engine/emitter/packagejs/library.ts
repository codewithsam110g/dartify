import { dirname, relative, basename } from "../../../paths";
import { DART_BUILT_IN_IDENTIFIERS, DART_RESERVED_WORDS } from "@engine/semantic/keywords";
import {
  IMPORT_CLOSE,
  IMPORT_OPEN,
  IMPORT_SEP,
  SUPPORT_CLOSE,
  SUPPORT_OPEN,
} from "./markers";
import { dartString, pascalWords, stableHash } from "./text";

/**
 * Per-library import planning and backend-minted support declarations.
 *
 * Emission writes placeholder tokens for every foreign type name and every
 * support typedef; `finish()` resolves them once the whole library body is
 * known. Deferring the decision is what makes it deterministic and
 * collision-safe (`E-08`, `E-23`, `E-26`): a name is imported unprefixed with
 * `show` only when exactly one library supplies it and nothing local claims
 * it; otherwise every use of that library is qualified through an allocated
 * prefix. Support names are allocated over the full set of requested support
 * keys, never by first claimant.
 *
 * The placeholders are private-use code points (`markers.ts`). Input text can
 * hold any code point, so every sink that copies it into emitted text escapes
 * those first; a token in the body is therefore always one this plan issued.
 */

/** Unqualified names the generated code relies on from dart:core/package:js. */
export const CORE_NAMES: ReadonlySet<string> = new Set([
  "bool",
  "num",
  "int",
  "double",
  "String",
  "List",
  "Map",
  "Set",
  "Iterable",
  "Object",
  "Function",
  "Future",
  "DateTime",
  "BigInt",
  "Never",
  "Null",
  "Record",
  "Type",
  "Symbol",
  "Error",
  "Exception",
  "StateError",
  "RegExp",
  "Duration",
  "Pattern",
  "Comparable",
  "Iterator",
  "JS",
  "anonymous",
  "staticInterop",
  "allowInterop",
  "dynamic",
  "void",
]);

export interface SupportDeclaration {
  /** Identity of the declaration; equal keys share one declaration. */
  key: string;
  /** Preferred readable name. */
  base: string;
  /** Renders the complete declaration given its allocated name. */
  render: (name: string) => string[];
  /**
   * Other top-level names `render` declares, derived from the allocated name
   * (`JSDate` also declares `JSDateToDateTime`): the allocated name is only
   * free when these are too.
   */
  companions?: (name: string) => string[];
  /** Whether a use of this name admits null without a `?`. */
  dynamicLike: boolean;
}

export class LibraryPlan {
  private readonly declared = new Set<string>();
  private readonly published = new Set<string>();
  private readonly uris: string[] = [];
  private readonly uriIndex = new Map<string, number>();
  private readonly supports: SupportDeclaration[] = [];
  private readonly supportIndex = new Map<string, number>();

  /**
   * `coreNames` are the unqualified names the generated code relies on: a
   * library name or import that would shadow one is never taken. The
   * `package:js` backend's set is the default; another backend passes its own.
   *
   * `wholeImports` are libraries imported without a `show` list (the
   * `dart:js_interop` backend's, whose extensions must be in scope). Their
   * names are written bare unless the library declares the same name or
   * another import supplies it, which adds a prefixed import beside the whole one.
   */
  /**
   * `strictPrefixes`: an import prefix also avoids built-in identifiers (which
   * Dart forbids as prefix names) and every identifier the library's code
   * uses (a member or parameter of that name would shadow it). Off for the
   * package:js backend, whose output stays byte-identical to v1's.
   */
  constructor(
    private readonly outputPath: string,
    private readonly coreNames: ReadonlySet<string> = CORE_NAMES,
    private readonly wholeImports: ReadonlySet<string> = new Set(),
    private readonly strictPrefixes = false,
  ) {}

  /** Records a top-level name this library declares. */
  declare(name: string): void {
    this.declared.add(name);
  }

  /**
   * A top-level name this library declares that no line scan can see: a
   * declaration with a body, such as a `js_util`-bound static (HD-26), which
   * the library's public names must still list.
   */
  declarePublic(name: string): void {
    this.declared.add(name);
    this.published.add(name);
  }

  /** The names `declarePublic` recorded. */
  publicDeclarations(): ReadonlySet<string> {
    return this.published;
  }

  isDeclared(name: string): boolean {
    return this.declared.has(name);
  }

  /** A use of `name` exported by the Dart library at `uri`. */
  importName(uri: string, name: string): string {
    let index = this.uriIndex.get(uri);
    if (index === undefined) {
      index = this.uris.length;
      this.uris.push(uri);
      this.uriIndex.set(uri, index);
    }
    return `${IMPORT_OPEN}${index}${IMPORT_SEP}${name}${IMPORT_CLOSE}`;
  }

  /** A use of `name` declared by another generated library. */
  siblingName(targetOutputPath: string, name: string): string {
    return this.importName(siblingUri(this.outputPath, targetOutputPath), name);
  }

  /** A use of a backend-minted support declaration. */
  support(declaration: SupportDeclaration): string {
    let index = this.supportIndex.get(declaration.key);
    if (index === undefined) {
      index = this.supports.length;
      this.supports.push(declaration);
      this.supportIndex.set(declaration.key, index);
    }
    return `${SUPPORT_OPEN}${index}${SUPPORT_CLOSE}`;
  }

  /**
   * Resolves every token in `body`, appends the support section, and returns
   * the import directives plus the final body.
   */
  finish(
    body: string,
    supportHeader: string[],
  ): { imports: string[]; body: string } {
    // 1. Support names, allocated against everything that could collide.
    const requestedImportNames = new Set<string>();
    for (const match of body.matchAll(tokenPattern())) {
      requestedImportNames.add(match[2]);
    }
    const supportNames = this.allocateSupportNames(requestedImportNames);
    const supportSection: string[] = [];
    // Only supports whose token survives into the body: probing a type can
    // register one that the final text never uses.
    const used = this.supports
      .map((declaration, index) => ({ declaration, name: supportNames[index], index }))
      .filter(({ index }) => body.includes(`${SUPPORT_OPEN}${index}${SUPPORT_CLOSE}`));
    if (used.length > 0) {
      supportSection.push("", ...supportHeader, ...(supportHeader.length > 0 ? [""] : []));
      const ordered = used.sort((a, b) => a.name.localeCompare(b.name));
      for (const { declaration, name } of ordered) {
        supportSection.push(...declaration.render(name), "");
      }
    }
    let text = [body, ...supportSection].join("\n");
    text = text.replace(
      new RegExp(`${SUPPORT_OPEN}(\\d+)${SUPPORT_CLOSE}`, "g"),
      (_, index) => supportNames[Number(index)],
    );

    // 2. Import decisions over the complete text, support section included.
    const local = new Set([...this.declared, ...supportNames]);
    const urisByName = new Map<string, Set<number>>();
    for (const match of text.matchAll(tokenPattern())) {
      const index = Number(match[1]);
      let set = urisByName.get(match[2]);
      if (!set) urisByName.set(match[2], (set = new Set()));
      set.add(index);
    }
    const shown = new Map<number, Set<string>>();
    const prefixed = new Set<number>();
    const prefixedNames = new Set<string>();
    for (const [name, uris] of urisByName) {
      const whole = [...uris].every((index) => this.wholeImports.has(this.uris[index]));
      const clash = uris.size > 1 || local.has(name) || (!whole && this.coreNames.has(name));
      for (const index of uris) {
        if (clash) {
          prefixed.add(index);
          prefixedNames.add(`${index}\u0000${name}`);
        } else {
          let set = shown.get(index);
          if (!set) shown.set(index, (set = new Set()));
          set.add(name);
        }
      }
    }

    const unprefixedImported = new Set(
      [...shown.values()].flatMap((names) => [...names]),
    );
    const prefixes = new Map<number, string>();
    const takenPrefixes = new Set<string>([
      ...local,
      ...unprefixedImported,
      ...this.coreNames,
    ]);
    if (this.strictPrefixes) {
      for (const word of codeWords(text)) takenPrefixes.add(word);
      for (const word of DART_BUILT_IN_IDENTIFIERS) takenPrefixes.add(word);
    }
    for (const index of [...prefixed].sort((a, b) =>
      this.uris[a].localeCompare(this.uris[b]),
    )) {
      const base = prefixBase(this.uris[index]);
      let candidate = base;
      for (let n = 2; takenPrefixes.has(candidate) || DART_RESERVED_WORDS.has(candidate); n++) {
        candidate = `${base}${n}`;
      }
      takenPrefixes.add(candidate);
      prefixes.set(index, candidate);
    }

    text = text.replace(tokenPattern(), (_, rawIndex: string, name: string) => {
      const index = Number(rawIndex);
      return prefixedNames.has(`${index}\u0000${name}`)
        ? `${prefixes.get(index)}.${name}`
        : name;
    });

    const imports: string[] = [];
    const ordered = this.uris
      .map((uri, index) => ({ uri, index }))
      .filter(({ index }) => shown.has(index) || prefixes.has(index))
      .sort((a, b) => importRank(a.uri) - importRank(b.uri) || a.uri.localeCompare(b.uri));
    for (const { uri, index } of ordered) {
      const names = shown.get(index);
      if (names) {
        if (this.wholeImports.has(uri)) {
          imports.push(`import ${dartString(uri, "'")};`);
        } else {
          imports.push(`import ${dartString(uri, "'")} show ${[...names].sort().join(", ")};`);
        }
      }
      const prefix = prefixes.get(index);
      if (prefix) {
        // An explicit dart:core import suppresses the implicit one.
        if (uri === "dart:core") imports.push("import 'dart:core';");
        imports.push(`import ${dartString(uri, "'")} as ${prefix};`);
      }
    }
    return { imports, body: text };
  }

  /** Whether a support token in emitted text names a dynamic-like typedef. */
  supportIsDynamicLike(token: string): boolean {
    const match = token.match(new RegExp(`^${SUPPORT_OPEN}(\\d+)${SUPPORT_CLOSE}$`));
    return match ? this.supports[Number(match[1])].dynamicLike : false;
  }

  private allocateSupportNames(requestedImportNames: Set<string>): string[] {
    const taken = (name: string) =>
      this.declared.has(name) ||
      this.coreNames.has(name) ||
      requestedImportNames.has(name) ||
      DART_RESERVED_WORDS.has(name);
    const names: string[] = new Array(this.supports.length);
    const groups = new Map<string, number[]>();
    this.supports.forEach((declaration, index) => {
      const group = groups.get(declaration.base) ?? [];
      group.push(index);
      groups.set(declaration.base, group);
    });
    const used = new Set<string>();
    // A name is free when neither it nor anything its declaration derives
    // from it is taken, here or by an earlier support.
    const free = (index: number, candidate: string) =>
      [candidate, ...(this.supports[index].companions?.(candidate) ?? [])].every(
        (name) => !used.has(name) && !taken(name),
      );
    const claim = (index: number, name: string) => {
      names[index] = name;
      used.add(name);
      for (const companion of this.supports[index].companions?.(name) ?? []) used.add(companion);
    };
    for (const base of [...groups.keys()].sort()) {
      const members = groups
        .get(base)!
        .sort((a, b) => this.supports[a].key.localeCompare(this.supports[b].key));
      if (members.length === 1 && free(members[0], base)) {
        claim(members[0], base);
        continue;
      }
      for (const index of members) {
        let length = 6;
        let candidate = `${base}_${stableHash(this.supports[index].key, length)}`;
        while (!free(index, candidate) && length < 8) {
          length++;
          candidate = `${base}_${stableHash(this.supports[index].key, length)}`;
        }
        for (let n = 2; !free(index, candidate); n++) {
          candidate = `${base}_${stableHash(this.supports[index].key, 8)}_${n}`;
        }
        claim(index, candidate);
      }
    }
    return names;
  }
}

function tokenPattern(): RegExp {
  return new RegExp(`${IMPORT_OPEN}(\\d+)${IMPORT_SEP}([^${IMPORT_CLOSE}]+)${IMPORT_CLOSE}`, "g");
}

/** Matches a whole emitted type that is exactly one support token. */
/** A type's text with every import token replaced by the bare name it stands for. */
export function withoutImportTokens(text: string): string {
  return text.replace(tokenPattern(), (_, _index: string, name: string) => name);
}

export function isSupportToken(text: string): boolean {
  return new RegExp(`^${SUPPORT_OPEN}\\d+${SUPPORT_CLOSE}$`).test(text);
}

function importRank(uri: string): number {
  if (uri.startsWith("dart:")) return 0;
  if (uri.startsWith("package:")) return 1;
  return 2;
}

/** Identifiers on the lines of generated code that are not comments, import tokens left out. */
function codeWords(text: string): Set<string> {
  const words = new Set<string>();
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("//")) continue;
    const code = line.replace(tokenPattern(), " ").replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, " ");
    for (const match of code.matchAll(/[A-Za-z_$][\w$]*/g)) words.add(match[0]);
  }
  return words;
}

function prefixBase(uri: string): string {
  const stem = uri.startsWith("dart:")
    ? uri.slice("dart:".length)
    : decodeSegment(basename(uri)).replace(/\.dart$/, "");
  const words = stem.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const safe = words || "lib";
  return /^[0-9]/.test(safe) ? `lib_${safe}` : safe;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Characters a URI path segment may carry as they are (RFC 3986 `pchar`
 * without `:`, which in the first segment of a relative reference reads as a
 * scheme). Everything else, every byte of a non-ASCII character included, is
 * percent-encoded: `#` and `?` would end the path, `%` would start an
 * escape, and Dart resolves `a:b.dart` and `a\b.dart` as something else.
 */
const URI_SEGMENT_SAFE = /[A-Za-z0-9\-._~!$&'()*+,;=@]/;
const UTF8 = new TextEncoder();

function encodeSegment(segment: string): string {
  let encoded = "";
  for (const char of segment) {
    if (URI_SEGMENT_SAFE.test(char)) encoded += char;
    else {
      for (const byte of UTF8.encode(char)) {
        encoded += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
      }
    }
  }
  return encoded;
}

/**
 * The URI one generated library imports or exports another by: the relative
 * path between the two files the emitter writes, percent-encoded per segment.
 * It is a URI, not yet a Dart string: directives write it through `dartString`.
 */
export function siblingUri(fromOutput: string, toOutput: string): string {
  const path = relative(dirname(fromOutput), toOutput);
  return path.split("/").map(encodeSegment).join("/");
}

/** Derived readable base for a support typedef from arbitrary text. */
export function supportBase(prefix: string, text: string): string {
  const words = pascalWords(text);
  return `${prefix}${words || "Type"}`;
}
