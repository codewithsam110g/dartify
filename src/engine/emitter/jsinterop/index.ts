import { basename } from "../../../paths";
import { Symbol, SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { IRDeclKind } from "@ir/declaration";
import {
  Backend,
  BackendDiagnostic,
  LibraryInput,
  RenderedLibrary,
  RenderSession,
  SUPPORT_LIBRARY,
} from "../backend";
import { EmittedDeclaration, isJsPropertyPath, jsPath } from "../packagejs/declarations";
import { declareTopLevel, formatExport, libraryName, LibraryDraft, resolveExports } from "../packagejs/index";
import { LibraryPlan, siblingUri } from "../packagejs/library";
import { EXPORTS_MARKER } from "../packagejs/markers";
import { ProgramIndex, sdkAugmentation } from "../packagejs/program";
import { planPublicNames, PublicNameEmitters } from "../packagejs/publicNames";
import { needsRuntimePath, planRoutes, RoutePlan, umdRootOf } from "../packagejs/routes";
import { commentLines } from "../packagejs/text";
import { EmitContext } from "../packagejs/types";
import {
  emitAnonymousDefault,
  emitAugmentation,
  emitClass,
  emitEnum,
  emitFunction,
  emitInterface,
  emitTypeAlias,
  emitVariable,
} from "./declarations";
import { JS_INTEROP_CORE_NAMES } from "./names";
import { renderSupportLibrary, SUPPORT_PUBLIC_NAMES, supportExports } from "./support";
import { emitTypeParams, JS_INTEROP, JS_INTEROP_UNSAFE, JsEmitContext, jsMapping } from "./types";

const TYPE_DEFINITIONS_HEADER = [
  "// " + "-".repeat(75),
  "// Type definitions",
  "//",
  "// TypeScript constructs with no direct Dart representation. Each one is",
  "// stated once, with its original spelling, and every use site refers to it",
  "// by name. Replacing a `JSAny?` here upgrades every use site at once.",
  "// " + "-".repeat(75),
];

/** Libraries a generated library imports whole: their extensions (`toJS`, `getProperty`) must be in scope. */
const WHOLE_IMPORTS: ReadonlySet<string> = new Set([JS_INTEROP, JS_INTEROP_UNSAFE]);

/**
 * The v2 backend: `dart:js_interop` bindings, the interop Dart recommends
 * (https://dart.dev/interop/js-interop), with platform types from
 * `package:web`. It reads the same linked program as the `package:js` backend
 * and binds the same JavaScript paths.
 */
export interface JsInteropOptions {
  /** As for the `package:js` backend: the global that module libraries are reached through. */
  jsRoot?: string;
}

const JS_INTEROP_EMITTERS: PublicNameEmitters = {
  emitFunction: (facet, context) => emitFunction(facet, asJs(context)),
  emitVariable: (facet, context) => emitVariable(facet, asJs(context)),
  emitTypeParams,
  publicName: (name) => (name.startsWith("_") ? `$${name.slice(1)}` : name),
};

/**
 * Leading-underscore top-level exports (`_helper`, `_`) would be Dart-private
 * and unreachable from other libraries; in `js_interop` output they are
 * renamed to `$helper` / `$` (suffixed on collision) while keeping `@JS("_…")`
 * (D-34).
 */
function allocatePublicTopLevelNames(
  symbols: ReadonlyMap<string, readonly Symbol[]>,
): Map<SymbolFacet, string> {
  const byFile = new Map<string, { fqn: string; facet: SymbolFacet }[]>();
  for (const [fqn, group] of symbols) {
    const file = sourceFileOfFQN(fqn);
    const list = byFile.get(file) ?? [];
    for (const symbol of group) {
      for (const facet of symbol.facets) {
        if (!facet.emit || facet.ir.modifiers.isAnonymousDefault) continue;
        list.push({ fqn, facet });
      }
    }
    byFile.set(file, list);
  }
  const renamed = new Map<SymbolFacet, string>();
  for (const entries of byFile.values()) {
    const taken = new Set<string>(JS_INTEROP_CORE_NAMES);
    const privateEntries: { fqn: string; facet: SymbolFacet; raw: string }[] = [];
    for (const entry of entries) {
      const raw = entry.facet.ir.dartName ?? entry.facet.ir.name;
      if (raw.startsWith("_")) privateEntries.push({ ...entry, raw });
      else taken.add(raw);
    }
    privateEntries.sort(
      (a, b) => a.facet.origin.sourceOrder - b.facet.origin.sourceOrder || a.fqn.localeCompare(b.fqn),
    );
    for (const { facet, raw } of privateEntries) {
      const stem = `$${raw.slice(1)}`;
      let candidate = stem;
      let suffix = 2;
      while (taken.has(candidate)) candidate = `${stem}_${suffix++}`;
      taken.add(candidate);
      renamed.set(facet, candidate);
    }
  }
  return renamed;
}

/** The emit context every jsinterop library is rendered with carries `needs`; the shared helpers pass it through. */
function asJs(context: EmitContext): JsEmitContext {
  return (context as JsEmitContext).needs ? (context as JsEmitContext) : { ...context, needs: { unsafe: false } };
}

/** Keeps only minted aliases whose Dart name is actually referenced in `body`. */
function reachableMinted(
  minted: readonly { symbol: Symbol; facet: SymbolFacet }[],
  body: readonly string[],
  index: ProgramIndex,
): { symbol: Symbol; facet: SymbolFacet }[] {
  if (minted.length === 0) return [];
  const words = new Set<string>();
  for (const line of body) {
    if (line.trimStart().startsWith("//")) continue;
    for (const match of line.matchAll(/[A-Za-z_$][\w$]*/g)) words.add(match[0]);
  }
  return minted.filter(({ facet }) => words.has(index.dartNameOf(facet)));
}

const hasJsInteropHostMapping = (identity: import("@ir/type").IRHostTypeIdentity): boolean =>
  jsMapping(identity) !== undefined;

export function createJsInteropBackend(options: JsInteropOptions = {}): Backend {
  return {
    id: "js_interop",
    renderLibraries(inputs: readonly LibraryInput[], session?: RenderSession): Map<string, RenderedLibrary> {
      if (inputs.length === 0) return new Map();
      const topLevelNames = allocatePublicTopLevelNames(inputs[0].program.symbols);
      const index = new ProgramIndex(
        inputs[0].program.symbols,
        inputs[0].outputPathOfFile,
        topLevelNames,
        hasJsInteropHostMapping,
      );
      const routes = planRoutes(inputs[0].program, options.jsRoot);
      const drafts = new Map<string, LibraryDraft>();
      for (const input of inputs) {
        const cached = session?.cache.get(input.sourceFile) as LibraryDraft | undefined;
        const reusable =
          cached !== undefined &&
          !session!.dirty.has(input.sourceFile) &&
          !cached.volatile &&
          cached.routeKey === exportKeyOf(input, index, routes);
        const draft = reusable ? cached : renderLibrary(input, index, options, routes);
        session?.cache.set(input.sourceFile, draft);
        drafts.set(input.sourceFile, draft);
      }
      if (session) {
        const live = new Set(inputs.map((input) => input.sourceFile));
        for (const file of [...session.cache.keys()]) if (!live.has(file)) session.cache.delete(file);
      }
      const usesSupport = [...drafts.values()].some((draft) =>
        draft.reExports.some((directive) => directive.targetFile === SUPPORT_LIBRARY),
      );
      if (usesSupport) {
        drafts.set(SUPPORT_LIBRARY, {
          content: `${renderSupportLibrary().replace(/\n$/, "")}\n`,
          diagnostics: [],
          publicNames: new Set(SUPPORT_PUBLIC_NAMES),
          reExports: [],
          comments: [],
          volatile: false,
          routeKey: "",
        });
      }
      const hidden = resolveExports(drafts);
      const result = new Map<string, RenderedLibrary>();
      for (const [file, draft] of drafts) {
        const exportLines = [
          ...draft.reExports
            .map((directive) => formatExport(directive, hidden.get(file)?.get(directive.uri) ?? []))
            .filter((line): line is string => line !== undefined),
          ...draft.comments,
        ];
        result.set(file, {
          content: draft.content.replace(EXPORTS_MARKER, () => (exportLines.length > 0 ? `\n${exportLines.join("\n")}\n` : "")),
          diagnostics: draft.diagnostics,
        });
      }
      return result;
    },
  };
}

function renderLibrary(input: LibraryInput, index: ProgramIndex, options: JsInteropOptions, routes: RoutePlan): LibraryDraft {
  const plan = new LibraryPlan(input.outputPath, JS_INTEROP_CORE_NAMES, WHOLE_IMPORTS, true);
  const root = umdRootOf(input.program, input.sourceFile) ?? options.jsRoot;
  const context: JsEmitContext = {
    plan,
    index,
    file: input.sourceFile,
    scope: new Map(),
    outputPath: input.outputPath,
    routes,
    needs: { unsafe: false },
    ...(root ? { jsRoot: root } : {}),
    ...(input.supportPath ? { shared: { path: input.supportPath, used: new Set<string>() } } : {}),
  };
  const diagnostics: BackendDiagnostic[] = [...routes.conflictsOf(input.sourceFile)];

  const facets = (symbols: readonly Symbol[]) =>
    symbols.flatMap((symbol) => symbol.facets.filter((facet) => facet.emit).map((facet) => ({ symbol, facet })));
  const declared = facets(input.symbols.filter((symbol) => !symbol.minted)).sort(
    (a, b) => a.facet.origin.sourceOrder - b.facet.origin.sourceOrder,
  );
  const minted = facets(input.symbols.filter((symbol) => symbol.minted)).sort((a, b) => a.symbol.fqn.localeCompare(b.symbol.fqn));

  const body: string[] = [];
  const unrouted = new Map<string, string>();
  const emitOne = ({ symbol, facet }: { symbol: Symbol; facet: SymbolFacet }) => {
    let emitted: EmittedDeclaration;
    if (routes.isMissing(symbol.fqn) && !unrouted.has(symbol.fqn)) {
      const bound = jsPath(facet, { ...context, currentFQN: symbol.fqn });
      unrouted.set(symbol.fqn, `${facet.ir.name} (${bound})`);
    }
    try {
      emitted = emitFacet(facet, context, symbol.fqn);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emitted = { lines: commentLines("//", `ERROR emitting ${symbol.fqn}: ${message}`), diagnostics: [] };
      diagnostics.push({ code: "EMIT_ERROR", file: input.sourceFile, name: symbol.fqn, message });
    }
    for (const line of emitted.lines) declareTopLevel(plan, line);
    if (emitted.lines.length > 0) body.push(...emitted.lines, "");
    for (const diagnostic of emitted.diagnostics) diagnostics.push({ ...diagnostic, file: input.sourceFile });
  };

  declared.forEach(emitOne);

  if (unrouted.size > 0) {
    const count = unrouted.size;
    diagnostics.push({
      code: "EXPORT_ROUTE_MISSING",
      file: input.sourceFile,
      name: input.sourceFile,
      message: `${count} declaration${count === 1 ? " is" : "s are"} not exported by any input file; ${count === 1 ? "it binds" : "each binds"} its own name: ${[...unrouted.values()].join(", ")}`,
    });
  }

  const unrooted = new Map<string, Set<string>>();
  if (!context.jsRoot) {
    for (const { symbol, facet } of declared) {
      const scope = facet.origin.scopes[0];
      if (scope?.kind !== "externalModule" || isJsPropertyPath(scope.specifier)) continue;
      if (!needsRuntimePath(symbol)) continue;
      const names = unrooted.get(scope.specifier) ?? new Set<string>();
      names.add(symbol.fqn);
      unrooted.set(scope.specifier, names);
    }
  }
  for (const [specifier, names] of [...unrooted].sort(([a], [b]) => a.localeCompare(b))) {
    diagnostics.push({
      code: "AMBIENT_MODULE_UNROOTED",
      file: input.sourceFile,
      name: specifier,
      message: `ambient module "${specifier}" has no JavaScript global to bind under: its ${names.size} value(s) bind bare globals; pass --js-root <global> to bind them under one`,
    });
  }

  const names = planPublicNames(input, index, context, JS_INTEROP_EMITTERS);
  for (const line of names.aliasLines) declareTopLevel(plan, line);
  body.push(...names.aliasLines);
  diagnostics.push(...names.diagnostics);

  const mintedToEmit = reachableMinted(minted, body, index);
  if (mintedToEmit.length > 0) {
    body.push(...TYPE_DEFINITIONS_HEADER, "");
    mintedToEmit.forEach(emitOne);
  }

  const directives = names.directives;
  if (context.shared && context.shared.used.size > 0) {
    directives.push({
      uri: siblingUri(input.outputPath, context.shared.path),
      targetFile: SUPPORT_LIBRARY,
      show: [...new Set([...context.shared.used].flatMap(supportExports))].sort(),
    });
    directives.sort((a, b) => a.uri.localeCompare(b.uri));
  }
  const finished = plan.finish(body.join("\n").replace(/\n+$/, ""), mintedToEmit.length > 0 ? [] : TYPE_DEFINITIONS_HEADER);

  const interop = `import '${JS_INTEROP}';`;
  const unsafe = `import '${JS_INTEROP_UNSAFE}';`;
  // A library of re-exports and aliases alone names nothing from dart:js_interop;
  // strip comment lines and string literals so docs or const-enum strings mentioning
  // `@JS(` or `.toJS` never force an unused import (REL-014).
  const codeOnly = finished.body
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n")
    .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, " ");
  const usesInterop =
    context.needs.unsafe || finished.imports.includes(interop) || /@JS\(|\.toJS\b|\.toDart/.test(codeOnly);
  const imports = [
    ...(usesInterop ? [interop] : []),
    ...(context.needs.unsafe ? [unsafe] : []),
    ...finished.imports.filter((line) => line !== interop && line !== unsafe),
  ];
  const header = [
    ...commentLines("//", `Generated by dart_bindgen from ${basename(input.sourceFile)}`),
    "// Do not edit directly",
    "",
    `library ${libraryName(input.sourceFile)};`,
    ...(imports.length > 0 ? ["", ...imports] : []),
    EXPORTS_MARKER,
    "",
  ];
  const content = `${[...header, finished.body].join("\n").replace(/\n+$/, "")}\n`.replace(`${EXPORTS_MARKER}\n`, () => EXPORTS_MARKER);
  const publicNames = new Set<string>();
  for (const line of finished.body.split("\n")) declareTopLevel({ declare: (name) => publicNames.add(name) }, line);
  for (const name of plan.publicDeclarations()) publicNames.add(name);
  for (const name of [...publicNames]) if (name.startsWith("_")) publicNames.delete(name);
  return {
    content,
    diagnostics,
    publicNames,
    reExports: directives,
    comments: names.comments,
    volatile: names.aliasLines.length > 0,
    routeKey: exportKeyOf(input, index, routes),
  };
}

function exportKeyOf(input: LibraryInput, index: ProgramIndex, routes: RoutePlan): string {
  const key = JSON.stringify([routes.keyOf(input.sourceFile), input.supportPath ?? null]);
  if (input.moduleExports.length === 0) return key;
  const dartNames = input.moduleExports.flatMap((record) =>
    record.kind === "named"
      ? (record.resolvedElements ?? []).flatMap((element) =>
          element.fqns.map((fqn) =>
            (index.symbols.get(fqn) ?? []).flatMap((symbol) =>
              symbol.facets.filter((facet) => facet.emit).map((facet) => index.dartNameOf(facet)),
            ),
          ),
        )
      : [],
  );
  return JSON.stringify([key, input.moduleExports, dartNames]);
}

function emitFacet(facet: SymbolFacet, context: JsEmitContext, fqn: string): EmittedDeclaration {
  if (facet.ir.modifiers.isAnonymousDefault) return emitAnonymousDefault(facet);
  if (context.index.isOwningAlias(facet)) return { lines: [], diagnostics: [] };
  const owner = context.index.aliasOwnerOf(fqn);
  const resolvedName = context.index.dartNameOf(owner ?? facet);
  if (owner || resolvedName !== (facet.ir.dartName ?? facet.ir.name)) {
    facet = {
      ...facet,
      ir: {
        ...facet.ir,
        dartName: resolvedName,
        ...(owner?.ir.jsDoc ? { jsDoc: owner.ir.jsDoc } : {}),
      },
    };
  }
  const scoped: JsEmitContext = { ...context, currentFQN: fqn };
  switch (facet.ir.kind) {
    case IRDeclKind.Class:
      return sdkAugmentation(facet, hasJsInteropHostMapping) ? emitAugmentation(facet, scoped) : emitClass(facet, scoped);
    case IRDeclKind.Interface:
      return sdkAugmentation(facet, hasJsInteropHostMapping) ? emitAugmentation(facet, scoped) : emitInterface(facet, scoped);
    case IRDeclKind.Function:
      return emitFunction(facet, scoped);
    case IRDeclKind.Variable:
      return emitVariable(facet, scoped);
    case IRDeclKind.TypeAlias:
      return emitTypeAlias(facet, scoped);
    case IRDeclKind.Enum:
      return emitEnum(facet, scoped);
  }
}
