import { legalDartName } from "@engine/semantic/keywords";
import { SymbolFacet } from "@/symbol";
import { IRClass } from "@ir/class";
import { IRDeclKind } from "@ir/declaration";
import { IREnum, IREnumMember } from "@ir/enum";
import { IRFunction } from "@ir/function";
import {
  IRGetAccessor,
  IRIndexSignatures,
  IRInterface,
  IRMethod,
  IRProperties,
  IRSetAccessor,
} from "@ir/interface";
import { IRBindingName } from "@ir/node";
import { IRConstructSignature, IRParameter, IRTypeParam } from "@ir/signature";
import { IRType, TypeKind } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import { IRVariable } from "@ir/variable";
import { enumValueType } from "./program";
import { forEachIRTypeIn } from "@ir/visit";
import { isCallableOnly, typedefCycle } from "./typedefs";
import { aliasUnionDisplay, isPlatformType } from "./types";
import { BROWSER_TYPES } from "./browserTypes";
import { codeSpan, commentLines, dartDocLines, dartString } from "./text";
import {
  constructorTypeParameter,
  core as coreName,
  dateSupport,
  EmitContext,
  emitType,
  emitTypeParams,
  GENERATED_LIBRARY,
  listElementOf,
  REST_ARITY,
  restElement,
  sdkMapping,
  typeAdmitsNull,
  withSubstitution,
  withTypeParams,
} from "./types";

/** A backend-level fact about one declaration, returned with its code. */
export interface EmitDiagnostic {
  code:
    | "ANONYMOUS_DEFAULT_NOT_BOUND"
    | "AUGMENTATION_MEMBER_UNSUPPORTED"
    | "CONSTRUCT_SIGNATURE_UNSUPPORTED"
    | "CONSTRUCTOR_TYPE_PARAMETER_DEGRADED"
    | "CONST_ENUM_MEMBER_WITHOUT_VALUE"
    | "HERITAGE_CYCLE"
    | "HERITAGE_DROPPED"
    | "HERITAGE_GENERIC_CONFLICT"
    | "HERITAGE_OVERLAP"
    | "NATIVE_NAME_CONFLICT";
  name: string;
  message: string;
}

export interface EmittedDeclaration {
  lines: string[];
  diagnostics: EmitDiagnostic[];
}

// ---------------------------------------------------------------------------
// Names

export function dartName(binding: IRBindingName): string {
  return binding.dartName ?? binding.name;
}

export function jsName(binding: IRBindingName): string {
  return binding.jsName ?? binding.name;
}

/**
 * A computed key (`[Symbol.iterator]`): read from the name as written, because
 * `jsName` is the decoded key, and `"[x]"` is an ordinary property named `[x]`.
 */
function isComputed(binding: IRBindingName): boolean {
  return binding.name.startsWith("[") && binding.name.endsWith("]");
}

function isRenamed(binding: IRBindingName): boolean {
  return dartName(binding) !== jsName(binding);
}

/**
 * Static members lowered to top-level `Owner_member` bindings: renamed ones,
 * and ones that collide with an inherited instance member, which Dart forbids
 * (`CONFLICTING_STATIC_AND_INSTANCE`).
 */
function isTopLevelStatic(
  member: IRBindingName & { isStatic: boolean },
  options: MemberOptions,
): boolean {
  if (!member.isStatic) return false;
  return isRenamed(member) || options.inherited.has(jsName(member));
}

/**
 * Whether `package:js` reads `@JS("<key>")` on an instance member as that key.
 * Verified under dart2js for getters, setters and methods: every string works
 * (spaces, quotes, `$`, line terminators, NUL, lone surrogates, `-`, `/`, `[`
 * and the rest) except three. A key containing `.` is a nested path
 * (`o["a"]["b"]`, and `.a` is `o[""]["a"]`); a key containing `,` is cut at the
 * comma (`a,b` reads `o["a"]`); the empty key reads the member's Dart name.
 * Those bind through `js_util` (HD-26).
 */
export function isInstanceKey(key: string): boolean {
  return key !== "" && !key.includes(".") && !key.includes(",");
}

/**
 * Whether a key is one segment of a dotted `@JS` path dart2js compiles as
 * written: a plain identifier name. A static or enum member of any other name
 * (`light-blue`, `16`, `q"t`, `a.b`) crashes the compiler as a path and is
 * bound through `js_util` (HD-26).
 */
export function isPathSegment(key: string): boolean {
  return /^[A-Za-z_$][\w$]*$/.test(key);
}

/**
 * Whether the member is bound through `js_util`: its key cannot be an `@JS` name
 * or path segment (HD-26), or it is a static of an owner whose own path cannot
 * be an `@JS` path (HD-27), so no `@JS` string can name it.
 */
function needsJsUtil(member: IRBindingName & { isStatic: boolean }, options: MemberOptions): boolean {
  if (member.isStatic) return options.staticsViaJsUtil === true || !isPathSegment(jsName(member));
  return !isInstanceKey(jsName(member));
}

/** `a`, `a.b`: a specifier JavaScript can address as a property path. */
export function isJsPropertyPath(specifier: string): boolean {
  return /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(specifier);
}

/**
 * The JavaScript object path of a top-level facet, as segments: an export name
 * is one segment whatever it holds (`"a.b"` is the key `a.b`), which a dotted
 * string cannot say (HD-27).
 *
 * Under a root the path an input file exports the declaration under decides
 * (HD-17); a declaration none exports keeps `<root>.<local name>`. Without a
 * root a module's declarations bind bare globals — except an ambient module
 * whose specifier is itself a valid path (`h3`), which prefixes it as before;
 * any other specifier (`@scope/pkg`) cannot appear in an `@JS` string
 * (dart2js crashes on it), so those bind bare globals too (HD-20).
 */
export function jsSegments(facet: SymbolFacet, context?: EmitContext): readonly string[] {
  if (context?.segmentsOverride) return context.segmentsOverride;
  const routed = context?.currentFQN ? context.routes?.routed(context.currentFQN) : undefined;
  if (routed) return routed;

  const scopes = facet.origin.scopes;
  // A module that declares `export as namespace L` is reached at runtime
  // through the global `L` (UMD), so its declarations bind `L.<name>`
  // (`E-42`). `declare global` declarations stay global.
  const isGlobal = scopes.some((scope) => scope.kind === "global");
  const isAmbientModule = scopes[0]?.kind === "externalModule";
  const root = isGlobal ? undefined : isAmbientModule || facet.origin.fileIsModule ? context?.jsRoot : undefined;
  const segments = scopes.flatMap((scope) => {
    if (scope.kind === "global") return [];
    if (scope.kind === "namespace") return scope.jsSegments;
    return root === undefined && isJsPropertyPath(scope.specifier) ? scope.specifier.split(".") : [];
  });
  return [...(root ? root.split(".") : []), ...segments, jsName(facet.ir)];
}

/** The dotted path a declaration binds, for every path whose segments are all identifiers (`jsSegments` says the rest). */
export function jsPath(facet: SymbolFacet, context?: EmitContext): string {
  return jsSegments(facet, context).join(".");
}

/**
 * Whether `package:js` can bind a path as an `@JS` string: every segment is
 * an identifier name. Any other (`Root.simple-alias`, `Root.a.b` for the key
 * `a.b`) is reached through `js_util` (HD-27).
 */
export function isExpressiblePath(segments: readonly string[]): boolean {
  return segments.every(isPathSegment);
}

/**
 * The `@JS` path of a class whose real path `package:js` cannot express
 * (HD-27): the path its declaration would have with no export route, which is
 * valid. It only types the class; constructors and statics read the real path
 * through `js_util`. It is under the root, so it never names a bare global
 * that dart2js reserves for a native class.
 */
function typingPath(facet: SymbolFacet, context: EmitContext): string {
  const own = jsSegments(facet, { ...context, routes: undefined, segmentsOverride: undefined });
  return isExpressiblePath(own) ? own.join(".") : dartName(facet.ir);
}

function jsAnnotation(path: string, indent = ""): string {
  return `${indent}@JS(${dartString(path)})`;
}

function memberAnnotation(binding: IRBindingName, indent = "  "): string[] {
  return isRenamed(binding) ? [jsAnnotation(jsName(binding), indent)] : [];
}

function computedComment(binding: IRBindingName, indent = "  "): string[] {
  return commentLines("//", `Unsupported computed JavaScript member preserved in IR: ${binding.name}`, indent);
}

function docs(node: { jsDoc?: string }, indent = ""): string[] {
  return dartDocLines(node.jsDoc, indent);
}

// ---------------------------------------------------------------------------
// Parameters

function parameterName(parameter: IRParameter): string {
  if (parameter.bindingPattern) {
    // `{p = null, d = false}` → `p_d` (js_facade_gen §12.1). The joined text is
    // a new identifier, so it is checked like any source name: `{switch: s}`
    // must not bind a parameter called `switch` (DAR-005).
    const names = [
      ...parameter.bindingPattern.text.matchAll(/(?:^|[{,[])\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)/g),
    ].map((match) => match[1]);
    const joined = names.join("_").replace(/^_+/, "");
    if (joined && /^[A-Za-z$][\w$]*$/.test(joined)) return legalDartName(joined, "parameter");
  }
  return dartName(parameter);
}

/**
 * The Dart names a signature's parameters are written with, one list per
 * parameter: one name, or `REST_ARITY` for a polyfilled rest parameter.
 *
 * Names are allocated here, after expansion, because expansion makes new
 * ones: a destructured `{p, d}` becomes `p_d` and a rest `args` becomes
 * `args1`…`args5`, and either can meet a parameter the source wrote with that
 * name (DAR-005). A name already taken gains a trailing `_`; a rest parameter
 * takes the first base whose every expansion is free.
 */
export function signatureParameterNames(parameters: readonly IRParameter[]): string[][] {
  const used = new Set<string>();
  const result: string[][] = parameters.map(() => []);
  // Written names first, so a source name keeps its spelling when an expansion
  // would collide with it; then joined destructuring names, then rest copies.
  for (const expanded of [false, true]) {
    parameters.forEach((parameter, index) => {
      if (parameter.isRest || (parameter.bindingPattern !== undefined) !== expanded) return;
      let name = parameterName(parameter);
      while (used.has(name)) name = `${name}_`;
      used.add(name);
      result[index] = [name];
    });
  }
  parameters.forEach((parameter, index) => {
    if (!parameter.isRest) return;
    let base = parameterName(parameter);
    const expand = (stem: string) =>
      Array.from({ length: REST_ARITY }, (_, i) => `${stem}${i + 1}`);
    while (expand(base).some((name) => used.has(name))) base = `${base}_`;
    const names = expand(base);
    names.forEach((name) => used.add(name));
    result[index] = names;
  });
  return result;
}

/** Positional parameters, with rest parameters polyfilled (`E-31`). */
export function formatParameters(
  parameters: readonly IRParameter[],
  context: EmitContext,
  modifier = "",
): string {
  const required: string[] = [];
  const optional: string[] = [];
  const names = signatureParameterNames(parameters);
  parameters.forEach((parameter, position) => {
    if (parameter.isRest) {
      const element = restElement(parameter, context);
      for (const name of names[position]) optional.push(`${modifier}${element} ${name}`);
      return;
    }
    const text = `${modifier}${emitType(parameter.type, context)} ${names[position][0]}`;
    (parameter.isOptional || optional.length > 0 ? optional : required).push(text);
  });
  const parts: string[] = [];
  if (required.length > 0) parts.push(required.join(", "));
  if (optional.length > 0) parts.push(`[${optional.join(", ")}]`);
  return parts.join(", ");
}

function nullableType(type: IRType, context: EmitContext): string {
  const text = emitType(type, context);
  return typeAdmitsNull(type, context) ? text : `${text}?`;
}

// ---------------------------------------------------------------------------
// Members shared by classes and interfaces

interface MemberSink {
  body: string[];
  extension: string[];
  topLevel: string[];
  /** The owner's JavaScript object, once a member that needs it has been written (`ownerObject`). */
  ownerObject?: string;
}

interface MemberOptions {
  ownerDartName: string;
  ownerJsPath: string;
  /** The owner's real path, segment by segment: what `ownerObject` reads (HD-26, HD-27). */
  ownerSegments: readonly string[];
  /**
   * The owner's real path is not an `@JS` path (HD-27), so its `@JS` annotation
   * only types it and every static member is a `js_util` accessor.
   */
  staticsViaJsUtil?: boolean;
  context: EmitContext;
  /**
   * Instance members inherited from project supertypes, by JavaScript name,
   * with the context their types are emitted in (type arguments substituted).
   */
  inherited: ReadonlyMap<string, readonly InheritedMember[]>;
  /** Class type parameters are not in scope for statics in Dart. */
  staticContext?: EmitContext;
}

function contextFor(member: { isStatic: boolean }, options: MemberOptions): MemberOptions {
  return member.isStatic && options.staticContext
    ? { ...options, context: options.staticContext }
    : options;
}

interface InheritedMember {
  member: IRProperties | IRMethod | IRGetAccessor | IRSetAccessor;
  kind: "property" | "method" | "getter" | "setter";
  context: EmitContext;
}

function covariantPrefix(member: IRBindingName & { isStatic: boolean }, options: MemberOptions): string {
  return !member.isStatic && options.inherited.has(jsName(member)) ? "covariant " : "";
}

/** The type an inherited member exposes (property/getter type, return type). */
function inheritedValueType(inherited: InheritedMember): IRType | undefined {
  const member = inherited.member as Partial<IRProperties & IRMethod & IRSetAccessor>;
  if (inherited.kind === "method") return member.returnType;
  if (inherited.kind === "setter") return member.parameter?.type;
  return member.type;
}

function isTopLike(text: string, context: EmitContext): boolean {
  return (
    text === "dynamic" ||
    text === "void" ||
    text === "Object?" ||
    context.plan.supportIsDynamicLike(text)
  );
}

/**
 * Whether `child` provably overrides `parent` in Dart. TypeScript checks
 * overrides structurally; Dart checks them nominally, so anything not
 * provable here is emitted with the parent's type instead.
 */
function provableSubtype(
  child: IRType,
  childContext: EmitContext,
  parent: IRType,
  parentContext: EmitContext,
): boolean {
  const c = emitType(child, childContext);
  const p = emitType(parent, parentContext);
  if (c === p || isTopLike(p, parentContext) || c === "Never") return true;
  const parentNullable = typeAdmitsNull(parent, parentContext);
  const childNullable = typeAdmitsNull(child, childContext);
  if (childNullable && !parentNullable) return false;
  const strip = (text: string) => (text.endsWith("?") ? text.slice(0, -1) : text);
  if (strip(c) === strip(p)) return true;
  if (strip(p) === "Object" || (strip(p) === "Function" && / Function[<(]/.test(c))) return true;
  if (c === "Null") return parentNullable;
  const childTarget = child.reference?.resolvedFQN;
  const parentTarget = parent.reference?.resolvedFQN;
  if (childTarget && parentTarget) {
    if (childTarget === parentTarget) return true;
    return reachesSupertype(childTarget, parentTarget, childContext);
  }
  return false;
}

function reachesSupertype(fromFQN: string, toFQN: string, context: EmitContext): boolean {
  const seen = new Set<string>();
  const queue = [fromFQN];
  while (queue.length > 0) {
    const fqn = queue.shift()!;
    if (fqn === toFQN) return true;
    if (seen.has(fqn)) continue;
    seen.add(fqn);
    const target = context.index.typeTarget(fqn);
    if (target?.kind !== "type") continue;
    const ir = target.facet.ir;
    if (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface) continue;
    for (const parent of parentsOf(ir as IRClass | IRInterface)) {
      if (parent.reference?.resolvedFQN) queue.push(parent.reference.resolvedFQN);
    }
  }
  return false;
}

/**
 * The context an overridden member's types are written in under the member that
 * overrides it. A method's own type parameters are not in the class-level
 * context it was inherited with: they stand for the overrider's, by position
 * (TypeScript matches them so when it compares the signatures, and Dart needs the
 * same count). A parameter the overrider has no counterpart for is left out of the
 * scope, so a class-level name it shadows cannot answer for it.
 */
function overriddenContext(
  inherited: InheritedMember,
  ownTypeParams: readonly IRTypeParam[] | undefined,
  ownContext: EmitContext,
): EmitContext {
  if (inherited.kind !== "method" || !ownTypeParams) return inherited.context;
  const parentParams = (inherited.member as IRMethod).typeParams;
  if (parentParams.length === 0) return inherited.context;
  const scope = new Map(inherited.context.scope);
  parentParams.forEach((parameter, index) => {
    const own = ownTypeParams[index];
    const text = own ? (ownContext.scope.get(own.name) ?? own.dartName ?? own.name) : undefined;
    if (text) scope.set(parameter.name, text);
    else scope.delete(parameter.name);
  });
  return { ...inherited.context, scope };
}

/** Emitted value type for an overriding member, corrected when unprovable. */
function overrideValueType(
  member: IRBindingName & { isStatic: boolean },
  type: IRType,
  text: string,
  options: MemberOptions,
  ownTypeParams?: readonly IRTypeParam[],
): string {
  if (member.isStatic) return text;
  const ancestors = options.inherited.get(jsName(member));
  if (!ancestors) return text;
  // The effective type is the first in [own, nearest, …, furthest] that is
  // provably a subtype of every type after it, so each ancestor's own
  // correction is respected.
  const chain: { type: IRType; context: EmitContext; optional: boolean }[] = [
    { type, context: options.context, optional: false },
    ...ancestors.flatMap((inherited) => {
      const parentType = inheritedValueType(inherited);
      return parentType
        ? [{
            type: parentType,
            context: overriddenContext(inherited, ownTypeParams, options.context),
            optional:
              inherited.kind === "property" && (inherited.member as IRProperties).isOptional,
          }]
        : [];
    }),
  ];
  for (let i = 0; i < chain.length; i++) {
    const ok = chain
      .slice(i + 1)
      .every((later) => provableSubtype(chain[i].type, chain[i].context, later.type, later.context));
    if (!ok) continue;
    if (i === 0) return text;
    const chosen = chain[i];
    const chosenText = emitType(chosen.type, chosen.context);
    return chosen.optional && !typeAdmitsNull(chosen.type, chosen.context)
      ? `${chosenText}?`
      : chosenText;
  }
  return text;
}

/**
 * Dart overrides must accept every positional argument the overridden member
 * accepts and require no more. TypeScript subtypes may declare fewer
 * parameters; the parent's extra ones are appended as optional.
 */
function overrideParameters(
  method: IRMethod,
  context: EmitContext,
  options: MemberOptions,
): string {
  const modifier = covariantPrefix(method, options);
  const inherited = method.isStatic ? undefined : options.inherited.get(jsName(method))?.[0];
  if (!inherited || inherited.kind !== "method") {
    return formatParameters(method.parameters, context, modifier);
  }
  const parent = inherited.member as IRMethod;
  // What the nearest ancestor is emitted with, not what it declares: its own
  // emission was padded with its ancestors' extra parameters, and this one
  // must accept every one of them too (DAR-006).
  const parentEffective = effectiveParameters(options.inherited.get(jsName(method)) ?? []);
  const parentRequired = parent.parameters.filter((p) => !p.isOptional && !p.isRest).length;
  const entries: { parameter: IRParameter; context: EmitContext }[] = [];
  method.parameters.forEach((parameter, index) => {
    let entry = { parameter, context };
    if (!parameter.isRest) {
      // A narrowed parameter is fine with `covariant`, a widened one always;
      // anything else is unrelated in Dart. The effective type is the first in
      // [own, nearest, …] related to every overridden declaration after it.
      const candidates = [
        { type: parameter.type, context },
        ...(options.inherited.get(jsName(method)) ?? [])
          .filter((ancestor) => ancestor.kind === "method")
          .flatMap((ancestor) => {
            const other = (ancestor.member as IRMethod).parameters[index];
            return other && !other.isRest
              ? [{ type: other.type, context: overriddenContext(ancestor, method.typeParams, context) }]
              : [];
          }),
      ];
      const related = (a: (typeof candidates)[number], b: (typeof candidates)[number]) =>
        provableSubtype(a.type, a.context, b.type, b.context) ||
        provableSubtype(b.type, b.context, a.type, a.context);
      const chosen =
        candidates.find((candidate, i) =>
          candidates.slice(i + 1).every((later) => related(candidate, later)),
        ) ?? candidates[candidates.length - 1];
      if (chosen !== candidates[0]) {
        entry = { parameter: { ...parameter, type: chosen.type }, context: chosen.context };
      }
    }
    if (index >= parentRequired && !parameter.isOptional && !parameter.isRest) {
      entry = { ...entry, parameter: { ...entry.parameter, isOptional: true } };
    }
    entries.push(entry);
  });
  const ownHasRest = method.parameters.some((parameter) => parameter.isRest);
  if (!ownHasRest) {
    for (const extra of parentEffective.slice(method.parameters.length)) {
      entries.push({
        parameter: { ...extra.parameter, isOptional: !extra.parameter.isRest },
        context: overriddenContext(extra.from, method.typeParams, context),
      });
    }
  }
  return formatMixedParameters(entries, modifier);
}

/**
 * The parameters an inherited method is emitted with, from the overridden
 * declarations nearest first: each one's own, then the extras the one above
 * it accepts, unless it ends in a rest parameter, which takes them all.
 */
function effectiveParameters(
  ancestors: readonly InheritedMember[],
): { parameter: IRParameter; from: InheritedMember }[] {
  let effective: { parameter: IRParameter; from: InheritedMember }[] = [];
  const methods = ancestors.filter((ancestor) => ancestor.kind === "method");
  for (const ancestor of [...methods].reverse()) {
    const own = (ancestor.member as IRMethod).parameters.map((parameter) => ({ parameter, from: ancestor }));
    const hasRest = own.some((entry) => entry.parameter.isRest);
    effective = hasRest ? own : [...own, ...effective.slice(own.length)];
  }
  return effective;
}

/** `formatParameters` for parameters drawn from different type contexts. */
function formatMixedParameters(
  entries: readonly { parameter: IRParameter; context: EmitContext }[],
  modifier: string,
): string {
  const required: string[] = [];
  const optional: string[] = [];
  const names = signatureParameterNames(entries.map((entry) => entry.parameter));
  entries.forEach(({ parameter, context }, position) => {
    if (parameter.isRest) {
      const element = restElement(parameter, context);
      for (const name of names[position]) optional.push(`${modifier}${element} ${name}`);
      return;
    }
    const text = `${modifier}${emitType(parameter.type, context)} ${names[position][0]}`;
    (parameter.isOptional || optional.length > 0 ? optional : required).push(text);
  });
  const parts: string[] = [];
  if (required.length > 0) parts.push(required.join(", "));
  if (optional.length > 0) parts.push(`[${optional.join(", ")}]`);
  return parts.join(", ");
}

function propertyType(property: IRProperties, context: EmitContext): string {
  return property.isOptional
    ? nullableType(property.type, context)
    : emitType(property.type, context);
}

/**
 * A member bound through `js_util` (HD-26): where its lines go, the Dart name
 * it takes, and the site it reads from. An instance member is a member of the
 * class's generated extension and reads `this`; a static or enum member is a
 * top-level accessor of the owner's library, `Owner_name`, and reads the
 * owner's JavaScript object.
 */
function jsUtilBinding(
  member: IRBindingName & { isStatic: boolean },
  sink: MemberSink,
  options: MemberOptions,
): { site: JsUtilSite; name: string; target: string[] } {
  const { context } = options;
  if (!member.isStatic) {
    // The extension's body sees the on-type's members unqualified: a member of the class
    // named like a `js_util` function must not capture the call (as in an augmentation).
    for (const fn of JS_UTIL_FUNCTIONS) if (context.shadowed?.has(fn)) context.plan.declare(fn);
    return { site: jsUtilSite(context, context, "  ", "this"), name: dartName(member), target: sink.extension };
  }
  const name = `${options.ownerDartName}_${dartName(member)}`;
  context.plan.declarePublic(name);
  return { site: jsUtilSite(context, context, "", ownerObject(sink, options)), name, target: sink.topLevel };
}

function emitProperty(
  property: IRProperties,
  sink: MemberSink,
  options: MemberOptions,
): void {
  if (isComputed(property)) {
    sink.body.push(...computedComment(property));
    return;
  }
  if (needsJsUtil(property, options)) {
    const { site, name, target } = jsUtilBinding(property, sink, options);
    const type = propertyType(property, options.context);
    target.push(...jsUtilGetter(site, name, property, property.type, type, property));
    if (!property.isReadonly) target.push(jsUtilSetter(site, name, property, type, "value"));
    return;
  }
  const type = overrideValueType(
    property,
    property.type,
    propertyType(property, options.context),
    options,
  );
  const name = dartName(property);
  if (isTopLevelStatic(property, options)) {
    const binding = `${options.ownerDartName}_${name}`;
    const path = `${options.ownerJsPath}.${jsName(property)}`;
    sink.topLevel.push(...docs(property), jsAnnotation(path), `external ${type} get ${binding};`);
    if (!property.isReadonly) {
      sink.topLevel.push(jsAnnotation(path), `external set ${binding}(${type} value);`);
    }
    return;
  }
  const target = isRenamed(property) ? sink.extension : sink.body;
  const statics = property.isStatic ? "static " : "";
  target.push(...docs(property, "  "));
  target.push(...memberAnnotation(property), `  external ${statics}${type} get ${name};`);
  if (!property.isReadonly) {
    target.push(
      ...memberAnnotation(property),
      `  external ${statics}set ${name}(${covariantPrefix(property, options)}${type} value);`,
    );
  }
}

/**
 * A Dart override must declare as many type parameters as the method it
 * overrides, and TypeScript does not require that (`id(x: string): string`
 * over `id<T>(x: T): T`). The override then takes the nearest overridden
 * method's type parameters, renamed apart from its own: its own types relate
 * to them through `overrideValueType` and `overrideParameters`, which widen
 * to the overridden types where no subtype is provable, and a type parameter
 * of its own that Dart cannot declare reads as its bound (PLN-005).
 */
function genericOverride(method: IRMethod, options: MemberOptions): IRMethod {
  if (method.isStatic) return method;
  const nearest = (options.inherited.get(jsName(method)) ?? []).find((ancestor) => ancestor.kind === "method");
  if (!nearest) return method;
  const parent = (nearest.member as IRMethod).typeParams;
  if (parent.length === method.typeParams.length) return method;
  // Own type parameters beyond the parent's count are replaced by their bound
  // (or `Object?`) everywhere in the signature.
  const kept = method.typeParams.slice(0, parent.length);
  const dropped = new Map<string, IRType>();
  for (const parameter of method.typeParams.slice(parent.length)) {
    dropped.set(parameter.name, parameter.constraint ?? OBJECT_NULLABLE);
  }
  const replace = (type: IRType): IRType => substituteTypeParameters(type, dropped);
  const own = new Set(kept.map((parameter) => parameter.name));
  const adopted: IRTypeParam[] = parent.map((parameter, index) => {
    const mine = kept[index];
    if (mine) return mine;
    let name = parameter.dartName ?? parameter.name;
    while (own.has(name) || options.context.scope.has(name)) name = `${name}$`;
    own.add(name);
    return { ...parameter, name, dartName: name };
  });
  return {
    ...method,
    typeParams: adopted,
    returnType: replace(method.returnType),
    parameters: method.parameters.map((parameter) => ({ ...parameter, type: replace(parameter.type) })),
  };
}

const OBJECT_NULLABLE: IRType = { kind: TypeKind.Object, name: "Object", isNullable: true } as IRType;

function substituteTypeParameters(type: IRType, map: ReadonlyMap<string, IRType>): IRType {
  if (map.size === 0) return type;
  const clone = structuredClone(type);
  const visit = (node: IRType): IRType => {
    if (node.kind === TypeKind.TypeReference && !node.reference && !node.host && map.has(node.name)) {
      return { ...structuredClone(map.get(node.name)!), isNullable: node.isNullable || map.get(node.name)!.isNullable };
    }
    for (const [key, value] of Object.entries(node)) {
      if (Array.isArray(value)) {
        (node as unknown as Record<string, unknown>)[key] = value.map((item) =>
          item && typeof item === "object" && "kind" in item ? visit(item as IRType) : item,
        );
      } else if (value && typeof value === "object" && "kind" in value) {
        (node as unknown as Record<string, unknown>)[key] = visit(value as IRType);
      }
    }
    return node;
  };
  return visit(clone);
}

function emitMethod(method: IRMethod, sink: MemberSink, options: MemberOptions): void {
  if (isComputed(method)) {
    sink.body.push(...computedComment(method));
    return;
  }
  if (needsJsUtil(method, options)) {
    const { site, name, target } = jsUtilBinding(method, sink, options);
    target.push(...jsUtilMethod(site, name, method, jsName(method)));
    return;
  }
  const generic = genericOverride(method, options);
  if (generic !== method) {
    sink.body.push(
      ...commentLines(
        "//",
        `${jsName(method)}: declared with ${method.typeParams.length} type parameters over a method with ${generic.typeParams.length}; a Dart override takes the overridden method's`,
        "  ",
      ),
    );
    method = generic;
  }
  const context = withTypeParams(options.context, method.typeParams);
  const returnType = overrideValueType(
    method,
    method.returnType,
    emitType(method.returnType, context),
    { ...options, context },
    method.typeParams,
  );
  const signature = `${returnType} %NAME%${emitTypeParams(method.typeParams, context)}(${overrideParameters(method, context, options)})`;
  const name = dartName(method);
  if (isTopLevelStatic(method, options)) {
    const binding = `${options.ownerDartName}_${name}`;
    sink.topLevel.push(
      ...docs(method),
      jsAnnotation(`${options.ownerJsPath}.${jsName(method)}`),
      `external ${signature.replace("%NAME%", binding)};`,
    );
    return;
  }
  const target = isRenamed(method) ? sink.extension : sink.body;
  const statics = method.isStatic ? "static " : "";
  target.push(
    ...docs(method, "  "),
    ...memberAnnotation(method),
    `  external ${statics}${signature.replace("%NAME%", name)};`,
  );
}

function emitGetter(getter: IRGetAccessor, sink: MemberSink, options: MemberOptions): void {
  if (isComputed(getter)) {
    sink.body.push(...computedComment(getter));
    return;
  }
  if (needsJsUtil(getter, options)) {
    const { site, name, target } = jsUtilBinding(getter, sink, options);
    target.push(...jsUtilGetter(site, name, getter, getter.type, emitType(getter.type, options.context), getter));
    return;
  }
  const type = overrideValueType(
    getter,
    getter.type,
    emitType(getter.type, options.context),
    options,
  );
  const name = dartName(getter);
  if (isTopLevelStatic(getter, options)) {
    sink.topLevel.push(
      ...docs(getter),
      jsAnnotation(`${options.ownerJsPath}.${jsName(getter)}`),
      `external ${type} get ${options.ownerDartName}_${name};`,
    );
    return;
  }
  const target = isRenamed(getter) ? sink.extension : sink.body;
  target.push(
    ...docs(getter, "  "),
    ...memberAnnotation(getter),
    `  external ${getter.isStatic ? "static " : ""}${type} get ${name};`,
  );
}

function emitSetter(setter: IRSetAccessor, sink: MemberSink, options: MemberOptions): void {
  if (isComputed(setter)) {
    sink.body.push(...computedComment(setter));
    return;
  }
  if (needsJsUtil(setter, options)) {
    const { site, name, target } = jsUtilBinding(setter, sink, options);
    const type = emitType(setter.parameter.type, options.context);
    target.push(jsUtilSetter(site, name, setter, type, parameterName(setter.parameter)));
    return;
  }
  const parameterType = overrideValueType(
    setter,
    setter.parameter.type,
    emitType(setter.parameter.type, options.context),
    options,
  );
  const parameter = `${covariantPrefix(setter, options)}${parameterType} ${parameterName(setter.parameter)}`;
  const name = dartName(setter);
  if (isTopLevelStatic(setter, options)) {
    sink.topLevel.push(
      jsAnnotation(`${options.ownerJsPath}.${jsName(setter)}`),
      `external set ${options.ownerDartName}_${name}(${parameter});`,
    );
    return;
  }
  const target = isRenamed(setter) ? sink.extension : sink.body;
  target.push(
    ...memberAnnotation(setter),
    `  external ${setter.isStatic ? "static " : ""}set ${name}(${parameter});`,
  );
}

function indexKey(type: IRType): "String" | "num" | "Object" {
  if (type.kind === TypeKind.String) return "String";
  if (type.kind === TypeKind.Number) return "num";
  return "Object";
}

/** Index signatures with their real key/value types (`E-14`, `E-34`). */
function emitIndexSignatures(
  signatures: readonly IRIndexSignatures[],
  sink: MemberSink,
  context: EmitContext,
): void {
  if (signatures.length === 0) return;
  const keys = [...new Set(signatures.map((signature) => indexKey(signature.keyType)))];
  const values = [...new Set(signatures.map((signature) => emitType(signature.valueType, context)))];
  const key = keys.length === 1 ? keys[0] : "Object";
  const value = values.length === 1 ? values[0] : "dynamic";
  sink.extension.push(`  external ${value} operator [](${key} key);`);
  if (signatures.every((signature) => !signature.isReadonly)) {
    sink.extension.push(`  external void operator []=(${key} key, ${value} value);`);
  }
}

interface MemberSet {
  properties: readonly IRProperties[];
  methods: readonly IRMethod[];
  getAccessors: readonly IRGetAccessor[];
  setAccessors: readonly IRSetAccessor[];
}

function emitMembers(members: MemberSet, sink: MemberSink, options: MemberOptions): void {
  for (const property of members.properties) emitProperty(property, sink, contextFor(property, options));
  for (const method of members.methods) emitMethod(method, sink, contextFor(method, options));
  for (const getter of members.getAccessors) emitGetter(getter, sink, contextFor(getter, options));
  for (const setter of members.setAccessors) emitSetter(setter, sink, contextFor(setter, options));
}

/** A context mapping a declaration's type parameters to `dynamic`. */
function staticContextOf(
  typeParams: readonly { name: string }[],
  context: EmitContext,
): EmitContext | undefined {
  if (typeParams.length === 0) return undefined;
  const scope = new Map(context.scope);
  for (const parameter of typeParams) scope.set(parameter.name, "dynamic");
  return { ...context, scope };
}

// ---------------------------------------------------------------------------
// Heritage

interface Heritage {
  extendsClause?: string;
  implementsClauses: string[];
  dropped: string[];
  /** Project interfaces/classes whose members a concrete class must restate. */
  implemented: (IRInterface | IRClass)[];
}

function heritageTarget(type: IRType, context: EmitContext) {
  const fqn = type.reference?.resolvedFQN;
  const target = fqn ? context.index.typeTarget(fqn) : undefined;
  return target?.kind === "type" ? target : undefined;
}

/** Whether a heritage type lowers to something Dart can `implement`. */
function implementable(type: IRType, context: EmitContext): boolean {
  const target = heritageTarget(type, context);
  if (target) {
    const ir = target.facet.ir;
    if (ir.kind === IRDeclKind.Class) return true;
    return (
      ir.kind === IRDeclKind.Interface &&
      !(isCallableOnly(ir as IRInterface, target.facet) && !typedefCycle(target.facet, context))
    );
  }
  const identity =
    type.host ??
    (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (identity) {
    switch (identity.qualifiedName) {
      case "Array":
      case "ReadonlyArray":
        return true;
      case "Partial":
      case "Required":
      case "Readonly":
        return !!type.genericArgs?.[0] && implementable(type.genericArgs[0], context);
    }
    return isPlatformType(identity);
  }
  return false;
}

/** Marks everything an implemented supertype (transitively) supplies. */
function provideDeep(
  declaration: IRClass | IRInterface,
  provide: (owner: IRClass | IRInterface) => void,
  context: EmitContext,
  seen = new Set<IRClass | IRInterface>(),
): void {
  if (seen.has(declaration)) return;
  seen.add(declaration);
  provide(declaration);
  for (const parent of parentsOf(declaration)) {
    const ir = heritageTarget(parent, context)?.facet.ir;
    if (ir && (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface)) {
      provideDeep(ir as IRClass | IRInterface, provide, context, seen);
    }
  }
}

function originalOf(type: IRType): string {
  return type.originalText ?? type.name;
}

const NATIVE_NAMES: ReadonlySet<string> = new Set(
  Object.values(BROWSER_TYPES).flatMap((names) => Object.keys(names)),
);

/**
 * dart2js rejects a non-static interop class bound to the same JavaScript
 * name as a class it implements natively (`AudioContext`, `WebGLProgram`).
 * That happens when a module library's exports are addressed as bare
 * globals; `--js-root` (for example `THREE`) qualifies them.
 */
function nativeConflict(path: string, name: string): EmitDiagnostic[] {
  return !path.includes(".") && NATIVE_NAMES.has(path)
    ? [{
        code: "NATIVE_NAME_CONFLICT",
        name,
        message: `${name} binds the bare global '${path}', which dart2js reserves for its native class; generate with --js-root <global> for module libraries`,
      }]
    : [];
}

interface ProvidedProperty {
  type: IRType;
  context: EmitContext;
  optional: boolean;
  readonly: boolean;
}

/** Instance properties and getters a declaration has, own first, then inherited. */
function providedProperties(
  declaration: IRClass | IRInterface,
  context: EmitContext,
  into = new Map<string, ProvidedProperty>(),
  seen = new Set<IRClass | IRInterface>(),
): Map<string, ProvidedProperty> {
  if (seen.has(declaration)) return into;
  seen.add(declaration);
  const setters = new Set(declaration.setAccessors.filter((s) => !s.isStatic).map((s) => jsName(s)));
  for (const property of declaration.properties) {
    if (property.isStatic || into.has(jsName(property))) continue;
    into.set(jsName(property), {
      type: property.type,
      context,
      optional: property.isOptional,
      readonly: property.isReadonly,
    });
  }
  for (const getter of declaration.getAccessors) {
    if (getter.isStatic || into.has(jsName(getter))) continue;
    into.set(jsName(getter), { type: getter.type, context, optional: false, readonly: !setters.has(jsName(getter)) });
  }
  for (const parent of parentsOf(declaration)) {
    const target = heritageTarget(parent, context);
    const ir = target?.facet.ir;
    if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface)) continue;
    const parentIR = ir as IRClass | IRInterface;
    providedProperties(
      parentIR,
      withSubstitution({ ...context, scope: new Map(context.scope) }, parentIR.typeParams, parent.genericArgs, context),
      into,
      seen,
    );
  }
  return into;
}

/**
 * Structural conformance (`E-43`): TypeScript accepts a `Vector3` wherever a
 * `Vector3Like` (`{ x; y; z }`) is expected; Dart needs the class to declare
 * it. Returns the shape interfaces this declaration provably satisfies and
 * does not already inherit: every shape property is present, no less
 * optional, writable when the shape's is, and of a provably compatible type,
 * and the shape has strictly fewer properties than the declaration provides.
 */
interface ShapeKeyMeta {
  optional: boolean;
  readonly: boolean;
}

const SHAPE_KEYS_CACHE = new WeakMap<object, Map<IRInterface, Map<string, ShapeKeyMeta>>>();

/**
 * Cached key/optionality/writability summary of a structural shape interface
 * (and its project parents) so non-matching `(class, shape)` pairs are rejected
 * in O(1) before walking heritage graphs or emitting types.
 */
function shapeKeys(declaration: IRInterface, index: EmitContext["index"]): Map<string, ShapeKeyMeta> {
  let byDecl = SHAPE_KEYS_CACHE.get(index);
  if (!byDecl) SHAPE_KEYS_CACHE.set(index, (byDecl = new Map()));
  const cached = byDecl.get(declaration);
  if (cached) return cached;
  const result = new Map<string, ShapeKeyMeta>();
  const collect = (decl: IRClass | IRInterface, seen: Set<IRClass | IRInterface>) => {
    if (seen.has(decl)) return;
    seen.add(decl);
    const setters = new Set<string>();
    for (const setter of decl.setAccessors) if (!setter.isStatic) setters.add(dartName(setter));
    for (const property of decl.properties) {
      if (property.isStatic) continue;
      const key = dartName(property);
      if (!result.has(key)) result.set(key, { optional: property.isOptional, readonly: property.isReadonly });
    }
    for (const getter of decl.getAccessors) {
      if (getter.isStatic) continue;
      const key = dartName(getter);
      if (!result.has(key)) result.set(key, { optional: false, readonly: !setters.has(key) });
    }
    const parents =
      decl.kind === IRDeclKind.Class
        ? [decl.extends, ...decl.implements].filter((type): type is IRType => !!type)
        : decl.extends;
    for (const parent of parents) {
      const fqn = parent.reference?.resolvedFQN;
      const target = fqn ? index.typeTarget(fqn) : undefined;
      if (target?.kind !== "type") continue;
      const ir = target.facet.ir;
      if (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface) {
        collect(ir as IRClass | IRInterface, seen);
      }
    }
  };
  collect(declaration, new Set());
  byDecl.set(declaration, result);
  return result;
}

function structuralConformances(
  declaration: IRClass | IRInterface,
  context: EmitContext,
): IRType[] {
  const self = context.currentFQN;
  if (!self) return [];
  const provided = providedProperties(declaration, context);
  if (provided.size < 2) return [];
  const result: IRType[] = [];
  for (const shape of context.index.shapes()) {
    if (shape.fqn === self) continue;
    const ir = shape.facet.ir as IRInterface;
    const keys = shapeKeys(ir, context.index);
    if (keys.size >= provided.size) continue;
    let keysFit = true;
    for (const [key, meta] of keys) {
      const own = provided.get(key);
      if (!own || (own.optional && !meta.optional) || (own.readonly && !meta.readonly)) {
        keysFit = false;
        break;
      }
    }
    if (!keysFit) continue;
    if (reachesSupertype(self, shape.fqn, context) || reachesSupertype(shape.fqn, self, context)) continue;
    // The shape's full property set, inherited included, on both sides.
    const required = [...providedProperties(ir, context)].map(([name, property]) => ({
      name,
      type: property.type,
      context: property.context,
      optional: property.optional,
      readonly: property.readonly,
    }));
    // Strict subset by name: conformance edges always go from more members to
    // fewer, so they can never form a cycle (equal shapes stay unrelated).
    if (required.length >= provided.size) continue;
    const fits = required.every((member) => {
      const own = provided.get(member.name);
      if (!own) return false;
      if (own.optional && !member.optional) return false;
      if (own.readonly && !member.readonly) return false;
      // A writable shape property would need a `covariant` setter for any
      // narrowing; require the identical type instead.
      if (!member.readonly) {
        return emitType(own.type, own.context) === emitType(member.type, member.context);
      }
      return provableSubtype(own.type, own.context, member.type, member.context);
    });
    if (!fits) continue;
    const name = ir.dartName ?? ir.name;
    result.push({
      kind: TypeKind.TypeReference,
      name,
      isNullable: false,
      originalText: name,
      reference: {
        writtenName: name,
        lookup: { kind: "checker", candidates: [shape.fqn] },
        resolvedFQN: shape.fqn,
        resolvedDartName: name,
      },
    });
  }
  return result;
}

function computeHeritage(
  extendsTypes: readonly IRType[],
  implementsTypes: readonly IRType[],
  context: EmitContext,
  isConcreteClass: boolean,
): Heritage {
  const heritage: Heritage = { implementsClauses: [], dropped: [], implemented: [] };
  for (const type of extendsTypes) {
    const target = heritageTarget(type, context);
    // Only a class extends, and only a class: an interface inherits through
    // `implements`, which needs no superclass constructor.
    if (isConcreteClass && target?.facet.ir.kind === IRDeclKind.Class && !heritage.extendsClause) {
      heritage.extendsClause = emitType(type, context);
    } else if (implementable(type, context) && (!isConcreteClass || target)) {
      heritage.implementsClauses.push(emitType(type, context));
      if (target && isConcreteClass) {
        heritage.implemented.push(target.facet.ir as IRInterface | IRClass);
      }
    } else {
      heritage.dropped.push(`extends ${originalOf(type)}`);
    }
  }
  for (const type of implementsTypes) {
    const target = heritageTarget(type, context);
    if (implementable(type, context) && (!isConcreteClass || target)) {
      heritage.implementsClauses.push(emitType(type, context));
      if (target && isConcreteClass) {
        heritage.implemented.push(target.facet.ir as IRInterface | IRClass);
      }
    } else {
      heritage.dropped.push(`implements ${originalOf(type)}`);
    }
  }
  heritage.implementsClauses = [...new Set(heritage.implementsClauses)];
  return heritage;
}

function heritageText(heritage: Heritage): string {
  let text = "";
  if (heritage.extendsClause) text += ` extends ${heritage.extendsClause}`;
  if (heritage.implementsClauses.length > 0) {
    text += ` implements ${heritage.implementsClauses.join(", ")}`;
  }
  return text;
}

function droppedHeritageComment(heritage: Heritage): string[] {
  return heritage.dropped.length > 0
    ? commentLines("//", `Heritage with no Dart class to inherit from: ${heritage.dropped.join(", ")}`)
    : [];
}

/** Instance member keys a declaration (and its project supertypes) provides. */
function instanceMemberKeys(
  declaration: IRClass | IRInterface,
  context: EmitContext,
  seen = new Set<IRClass | IRInterface>(),
  keyOf: (member: IRBindingName) => string = jsName,
  includeStatic = false,
): Set<string> {
  const keys = new Set<string>();
  if (seen.has(declaration)) return keys;
  seen.add(declaration);
  const add = (members: readonly (IRBindingName & { isStatic?: boolean })[]) => {
    for (const member of members) {
      if (includeStatic || !member.isStatic) keys.add(keyOf(member));
    }
  };
  add(declaration.properties);
  add(declaration.methods);
  add(declaration.getAccessors);
  add(declaration.setAccessors);
  const parents =
    declaration.kind === IRDeclKind.Class
      ? [declaration.extends, ...declaration.implements].filter((t): t is IRType => !!t)
      : declaration.extends;
  for (const parent of parents) {
    const target = heritageTarget(parent, context);
    if (!target) continue;
    const ir = target.facet.ir;
    if (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface) {
      for (const key of instanceMemberKeys(ir as IRClass | IRInterface, context, seen, keyOf, includeStatic)) {
        keys.add(key);
      }
    }
  }
  return keys;
}

function parentsOf(declaration: IRClass | IRInterface): IRType[] {
  return declaration.kind === IRDeclKind.Class
    ? [declaration.extends, ...declaration.implements].filter((t): t is IRType => !!t)
    : declaration.extends;
}

/**
 * Inherited JavaScript member names (for `covariant`) and every member Dart
 * name visible in the class body (for type-name shadowing).
 */
function inheritedMembers(
  declaration: IRClass | IRInterface,
  context: EmitContext,
): Map<string, InheritedMember[]> {
  const result = new Map<string, InheritedMember[]>();
  const seen = new Set<IRClass | IRInterface>([declaration]);
  const visit = (owner: IRClass | IRInterface, ownerContext: EmitContext) => {
    for (const parent of parentsOf(owner)) {
      const target = heritageTarget(parent, ownerContext);
      const ir = target?.facet.ir;
      if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface)) continue;
      const parentIR = ir as IRClass | IRInterface;
      if (seen.has(parentIR)) continue;
      seen.add(parentIR);
      const parentContext = withSubstitution(
        { ...ownerContext, scope: new Map(ownerContext.scope) },
        parentIR.typeParams,
        parent.genericArgs,
        ownerContext,
      );
      const add = (
        members: readonly (IRProperties | IRMethod | IRGetAccessor | IRSetAccessor)[],
        kind: InheritedMember["kind"],
      ) => {
        for (const member of members) {
          if (member.isStatic) continue;
          const chain = result.get(jsName(member)) ?? [];
          chain.push({ member, kind, context: parentContext });
          result.set(jsName(member), chain);
        }
      };
      add(parentIR.properties, "property");
      add(parentIR.methods, "method");
      add(parentIR.getAccessors, "getter");
      add(parentIR.setAccessors, "setter");
      visit(parentIR, parentContext);
    }
  };
  visit(declaration, context);
  return result;
}

function memberContext(
  declaration: IRClass | IRInterface,
  context: EmitContext,
): { context: EmitContext; inherited: Map<string, InheritedMember[]> } {
  const shadowed = instanceMemberKeys(declaration, context, new Set(), dartName, true);
  return {
    context: { ...context, shadowed },
    inherited: inheritedMembers(declaration, context),
  };
}

// ---------------------------------------------------------------------------
// Constructors

/** The class (or interface) whose construct signatures are being written. */
interface ConstructorOwner {
  name: string;
  /** Its FQN, to tell whether a signature's return type is the class itself. */
  fqn: string | undefined;
  typeParams: readonly IRTypeParam[];
}

/**
 * The context a construct signature is written in. A Dart constructor cannot be
 * generic, so the signature's own type parameters stand for the class's: each one
 * that is a whole type argument of the return type, when the return type is the
 * class itself, is the class's parameter at that position (the first, if it
 * appears at several), and the class's own bound governs
 * (`new <U>(x: U): Foo<U>` is `Foo(T x)`). One that is not fixed that way (absent
 * from the return type, only nested in an argument such as `Foo<U[]>`, or the
 * return type is not the class) is a named, documented typedef, and `degraded`
 * lists those the signature's parameters use (HD-25).
 */
function constructorEnvironment(
  signature: IRConstructSignature,
  owner: ConstructorOwner,
  context: EmitContext,
): { context: EmitContext; degraded: string[] } {
  if (signature.typeParams.length === 0) return { context, degraded: [] };
  const own = new Set(signature.typeParams.map((parameter) => parameter.name));
  const position = new Map<string, number>();
  const returned = signature.returnType;
  if (
    owner.fqn !== undefined &&
    returned?.kind === TypeKind.TypeReference &&
    returned.reference?.resolvedFQN === owner.fqn
  ) {
    (returned.genericArgs ?? []).forEach((argument, index) => {
      if (index >= owner.typeParams.length) return;
      const whole =
        argument.kind === TypeKind.TypeReference &&
        !argument.reference &&
        !argument.host &&
        !argument.isNullable &&
        (argument.genericArgs ?? []).length === 0 &&
        own.has(argument.name);
      if (whole && !position.has(argument.name)) position.set(argument.name, index);
    });
  }
  const used = new Set<string>();
  forEachIRTypeIn(signature.parameters, (type) => {
    if (type.kind === TypeKind.TypeReference && !type.reference && !type.host) used.add(type.name);
  });
  // Every text is read from the context as it is before any is rewritten: a swap
  // (`new <U, V>(…): Foo<V, U>`) reads both of the class's parameters.
  const texts = new Map<string, string>();
  const degraded: string[] = [];
  for (const parameter of signature.typeParams) {
    const at = position.get(parameter.name);
    if (at !== undefined) {
      const classParameter = owner.typeParams[at];
      texts.set(
        parameter.name,
        context.scope.get(classParameter.name) ?? classParameter.dartName ?? classParameter.name,
      );
      continue;
    }
    texts.set(parameter.name, constructorTypeParameter(context, owner.name, owner.fqn ?? owner.name, parameter.name));
    if (used.has(parameter.name)) degraded.push(parameter.name);
  }
  const scope = new Map(context.scope);
  for (const [name, text] of texts) scope.set(name, text);
  return { context: { ...context, scope }, degraded };
}

/**
 * A class whose real path `package:js` cannot express (HD-27) cannot have
 * `external` constructors, which would build `new <its @JS path>(…)`. Its
 * constructors are factories that construct the class from its object with
 * `js_util`.
 */
interface ConstructThrough {
  sink: MemberSink;
  owner: { ownerDartName: string; ownerSegments: readonly string[]; context: EmitContext };
  /** The Dart type a factory returns (`Box<T>`). */
  type: string;
}

function jsUtilConstructor(
  ctorName: string,
  parameters: readonly IRParameter[],
  scope: EmitContext,
  through: ConstructThrough,
): string[] {
  const { text, names, required } = jsUtilParameters(parameters, scope);
  // A member of the class named `callConstructor` would capture the call, as for an extension (`jsUtilBinding`).
  if (through.owner.context.shadowed?.has("callConstructor")) through.owner.context.plan.declare("callConstructor");
  const callConstructor = scope.plan.importName("package:js/js_util.dart", "callConstructor");
  const object = ownerObject(through.sink, through.owner);
  const call = (list: string) => `${callConstructor}<${through.type}>(${object}, ${list})`;
  const head = `  factory ${ctorName}(${text})`;
  if (required === names.length) return [`${head} => ${call(`[${names.join(", ")}]`)};`];
  const args = freshName("args", new Set(names));
  return [
    `${head} {`,
    `    final ${args} = <Object?>[${names.join(", ")}];`,
    `    while (${args}.length > ${required} && ${args}.last == null) {`,
    `      ${args}.removeLast();`,
    `    }`,
    `    return ${call(args)};`,
    `  }`,
  ];
}

function constructorLines(
  name: string,
  owner: ConstructorOwner,
  signatures: readonly IRConstructSignature[],
  context: EmitContext,
  generative: boolean,
  through?: ConstructThrough,
): { lines: string[]; diagnostics: EmitDiagnostic[] } {
  const lines: string[] = [];
  const diagnostics: EmitDiagnostic[] = [];
  signatures.forEach((signature, index) => {
    const ctorName = index === 0 ? name : `${name}.overload${index + 1}`;
    const keyword = index === 0 && generative ? "" : "factory ";
    const environment = constructorEnvironment(signature, owner, context);
    if (environment.degraded.length > 0) {
      const parameters = environment.degraded.join(", ");
      const inherited = owner.name === name ? "" : ` (inherited from ${owner.name})`;
      diagnostics.push({
        code: "CONSTRUCTOR_TYPE_PARAMETER_DEGRADED",
        name,
        message: `${name}: type parameter${environment.degraded.length > 1 ? "s" : ""} ${parameters} of a construct signature${inherited} cannot be mapped to a type parameter of ${owner.name} (it must be a whole type argument of the return type ${owner.name}<…>); Dart constructors cannot be generic, so it is a documented typedef for dynamic`,
      });
    }
    lines.push(
      ...docs(signature, "  "),
      ...(through
        ? jsUtilConstructor(ctorName, signature.parameters, environment.context, through)
        : [`  external ${keyword}${ctorName}(${formatParameters(signature.parameters, environment.context)});`]),
    );
  });
  return { lines, diagnostics };
}

/**
 * What a Dart caller may construct a class with, and whether TypeScript
 * forbids construction altogether.
 */
interface ConstructorPlan {
  /** Public constructor signatures: the class's own, or inherited when it declares none. */
  callable: IRConstructSignature[];
  /** The class that declares them: the class itself, or the superclass they are inherited from. */
  owner: ConstructorOwner;
  /**
   * The context the signatures are written in. An inherited constructor is the
   * superclass's, so its type parameters stand for the arguments the heritage
   * clauses gave them (`Child extends Base<string>` inherits `Child(String value)`),
   * through every level.
   */
  context: EmitContext;
  /**
   * The class has TypeScript constructors (its own, or the ones it inherits)
   * and none is public: `new C()` is a TypeScript error, so Dart must not get
   * a constructor either (the implicit one would build a Dart object that
   * bypasses the JavaScript constructor).
   */
  forbidden: boolean;
  /** The visibility that forbids it, for the doc comment. */
  hiddenBy?: "private" | "protected";
}

/**
 * Constructor signatures of a class, with a subclass that declares none
 * inheriting its superclass's, visibility included: TypeScript lets a subclass
 * of a `protected constructor` class declare a public one, but a subclass
 * without one stays as hidden as its parent. `protected` is not callable from
 * outside the hierarchy, which is all a Dart caller is.
 */
function constructorPlan(
  declaration: IRClass,
  context: EmitContext,
  fqn: string | undefined = context.currentFQN,
  seen = new Set<IRClass>(),
): ConstructorPlan {
  const owner: ConstructorOwner = { name: dartName(declaration), fqn, typeParams: declaration.typeParams };
  if (seen.has(declaration)) return { callable: [], owner, context, forbidden: false };
  seen.add(declaration);
  if (declaration.constructors.length > 0) {
    const callable = declaration.constructors.filter(
      (ctor) => ctor.visibility !== "private" && ctor.visibility !== "protected",
    );
    if (callable.length > 0) return { callable, owner, context, forbidden: false };
    // Private wins the label: a class with any private constructor is never extended.
    const hiddenBy = declaration.constructors.some((ctor) => ctor.visibility === "private")
      ? "private"
      : "protected";
    return { callable, owner, context, forbidden: true, hiddenBy };
  }
  if (!declaration.extends) return { callable: [], owner, context, forbidden: false };
  const target = heritageTarget(declaration.extends, context);
  if (target?.facet.ir.kind !== IRDeclKind.Class) return { callable: [], owner, context, forbidden: false };
  const parent = target.facet.ir as IRClass;
  return constructorPlan(
    parent,
    withSubstitution(context, parent.typeParams, declaration.extends.genericArgs, context),
    target.fqn,
    seen,
  );
}

// ---------------------------------------------------------------------------
// Declarations

export function emitClass(
  facet: SymbolFacet,
  context: EmitContext,
): EmittedDeclaration {
  const declaration = facet.ir as IRClass;
  const name = dartName(declaration);
  const segments = jsSegments(facet, context);
  // A route `@JS` cannot spell (HD-27): the annotation only types the class; constructors and statics reach it by js_util.
  const viaJsUtil = !isExpressiblePath(segments);
  const path = viaJsUtil ? typingPath(facet, context) : segments.join(".");
  const inner = withTypeParams(context, declaration.typeParams);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  const typeArgs = typeArguments(declaration.typeParams);
  const heritage = computeHeritage(
    declaration.extends ? [declaration.extends] : [],
    [...declaration.implements, ...structuralConformances(declaration, inner)],
    inner,
    true,
  );

  const sink: MemberSink = { body: [], extension: [], topLevel: [] };
  const scoped = memberContext(declaration, inner);
  const constructors = constructorPlan(declaration, scoped.context);
  const diagnostics: EmitDiagnostic[] = [];
  const through: ConstructThrough | undefined = viaJsUtil
    ? {
        sink,
        owner: { ownerDartName: name, ownerSegments: segments, context: scoped.context },
        type: `${name}${typeArgs}`,
      }
    : undefined;
  if (constructors.callable.length > 0) {
    const emitted = constructorLines(name, constructors.owner, constructors.callable, constructors.context, true, through);
    sink.body.push(...emitted.lines);
    diagnostics.push(...emitted.diagnostics);
  } else if (!constructors.forbidden) {
    sink.body.push(
      ...(through
        ? jsUtilConstructor(name, [], scoped.context, through)
        : [`  external ${name}();`]),
    );
  }
  // Dart wants a generative constructor behind every generative constructor of a subclass, and a class that
  // is all factories has none (`no_generative_constructors_in_superclass`). A Dart subclass of a class
  // constructed through js_util (HD-27) declares `external` constructors, or inherits the implicit one:
  // the class keeps a private one that is never called, and a subclass that declares none, and would
  // inherit the implicit one, gets its own.
  if (through && !constructors.forbidden) {
    const anchor = freshName("_", scoped.context.shadowed ?? new Set());
    sink.body.push(
      "  // Never called: lets a Dart subclass declare its own constructors, which the factories above do not.",
      "  // ignore: unused_element",
      `  external ${name}.${anchor}();`,
    );
  }
  if (constructors.forbidden && heritage.extendsClause && declaration.extends) {
    const target = heritageTarget(declaration.extends, inner);
    if (target && isFactoryOnly(target, inner)) {
      sink.body.push(
        `  // Its superclass ${target.facet.ir.name} has only factory constructors, so a generative one is declared here.`,
        `  external ${name}();`,
      );
    } else if (target && !hasZeroArgumentConstructor(target, inner)) {
      // The implicit constructor would call the superclass's with no
      // arguments, which it does not take (`no_default_super_constructor`):
      // a private external one replaces it, never called (PLN-010).
      sink.body.push(
        `  // Never called: ${target.facet.ir.name} has no constructor without arguments for an implicit one to call.`,
        "  // ignore: unused_element",
        `  external ${name}.${freshName("_", scoped.context.shadowed ?? new Set())}();`,
      );
    }
  }
  const options: MemberOptions = {
    ownerDartName: name,
    ownerJsPath: path,
    ownerSegments: segments,
    staticsViaJsUtil: viaJsUtil,
    context: scoped.context,
    inherited: scoped.inherited,
    staticContext: staticContextOf(declaration.typeParams, scoped.context),
  };
  emitMembers(declaration, sink, options);

  if (heritage.implemented.length > 0) {
    // A concrete Dart class must restate what it `implements`. Members the
    // class declares, or inherits through `extends`, are already present.
    // Keyed by role: a declared getter does not supply the setter an
    // implemented property requires.
    const provided = new Set<string>();
    const provide = (owner: IRClass | IRInterface) => {
      for (const property of owner.properties) {
        if (property.isStatic) continue;
        provided.add(`get:${jsName(property)}`);
        if (!property.isReadonly) provided.add(`set:${jsName(property)}`);
      }
      for (const method of owner.methods) if (!method.isStatic) provided.add(`method:${jsName(method)}`);
      for (const getter of owner.getAccessors) if (!getter.isStatic) provided.add(`get:${jsName(getter)}`);
      for (const setter of owner.setAccessors) if (!setter.isStatic) provided.add(`set:${jsName(setter)}`);
    };
    provide(declaration);
    let superclass = declaration.extends ? heritageTarget(declaration.extends, inner) : undefined;
    const seenSuper = new Set<string>();
    while (superclass?.facet.ir.kind === IRDeclKind.Class && !seenSuper.has(superclass.fqn)) {
      seenSuper.add(superclass.fqn);
      const superIR = superclass.facet.ir as IRClass;
      provide(superIR);
      // A superclass restates what it implements, so those count as provided.
      for (const parent of superIR.implements) {
        const implemented = heritageTarget(parent, inner)?.facet.ir;
        if (implemented && (implemented.kind === IRDeclKind.Interface || implemented.kind === IRDeclKind.Class)) {
          provideDeep(implemented as IRClass | IRInterface, provide, inner);
        }
      }
      superclass = superIR.extends ? heritageTarget(superIR.extends, inner) : undefined;
    }
    for (const [key, chain] of options.inherited) {
      // The nearest declaration of each role: a getter and a setter of the
      // same name are separate chain entries.
      const roles = new Map<InheritedMember["kind"], InheritedMember>();
      for (const entry of chain) if (!roles.has(entry.kind)) roles.set(entry.kind, entry);
      for (const inherited of roles.values()) {
      if (isComputed(inherited.member)) continue;
      const restated: MemberOptions = {
        ...options,
        context: { ...inherited.context, shadowed: scoped.context.shadowed },
        inherited: new Map(),
      };
      const set: MemberSet = { properties: [], methods: [], getAccessors: [], setAccessors: [] };
      if (inherited.kind === "property") {
        const property = inherited.member as IRProperties;
        const needGet = !provided.has(`get:${key}`);
        const needSet = !property.isReadonly && !provided.has(`set:${key}`);
        if (needGet && needSet) set.properties = [property];
        else if (needGet) set.properties = [{ ...property, isReadonly: true }];
        else if (needSet) {
          set.setAccessors = [{
            name: property.name,
            ...(property.dartName ? { dartName: property.dartName } : {}),
            ...(property.jsName ? { jsName: property.jsName } : {}),
            parameter: {
              name: "value",
              type: property.isOptional ? { ...property.type, isNullable: true } : property.type,
              isOptional: false,
              isRest: false,
            },
            isStatic: false,
            isAbstract: false,
          }];
        }
      }
      if (inherited.kind === "method" && !provided.has(`method:${key}`)) {
        set.methods = [inherited.member as IRMethod];
      }
      if (inherited.kind === "getter" && !provided.has(`get:${key}`)) {
        set.getAccessors = [inherited.member as IRGetAccessor];
      }
      if (inherited.kind === "setter" && !provided.has(`set:${key}`)) {
        set.setAccessors = [inherited.member as IRSetAccessor];
      }
      emitMembers(set, sink, restated);
      provide({
        properties: set.properties,
        methods: set.methods,
        getAccessors: set.getAccessors,
        setAccessors: set.setAccessors,
      } as unknown as IRClass);
      }
    }
  }
  emitIndexSignatures(declaration.indexSignatures, sink, inner);

  // A class TypeScript cannot construct is abstract, as an interface is (E-35):
  // Dart refuses `Name()`, instances from other APIs still bind, and a subclass
  // in any library still compiles (a private named constructor would not).
  const abstract = declaration.isAbstract || constructors.forbidden;
  const lines = [
    ...docs(declaration),
    ...(constructors.forbidden
      ? [`/// Not constructible from Dart: its TypeScript constructor is ${constructors.hiddenBy}.`]
      : []),
    ...droppedHeritageComment(heritage),
    jsAnnotation(path),
    ...(sink.body.length === 0
      ? [`${abstract ? "abstract " : ""}class ${name}${typeParams}${heritageText(heritage)} {}`]
      : [`${abstract ? "abstract " : ""}class ${name}${typeParams}${heritageText(heritage)} {`, ...sink.body, "}"]),
  ];
  appendExtension(lines, name, typeParams, typeArgs, sink.extension);
  lines.push(...sink.topLevel);
  return {
    lines,
    diagnostics: [
      ...heritage.dropped.map((text) => ({
        code: "HERITAGE_DROPPED" as const,
        name,
        message: `${name}: ${text} has no Dart class to inherit from`,
      })),
      ...diagnostics,
      ...(true ? nativeConflict(path, name) : []),
    ],
  };
}

/**
 * Whether a Dart subclass's implicit constructor can call this class's with
 * no arguments: its generative constructor takes none, or it has the implicit
 * one itself. A class TypeScript forbids constructing keeps the implicit one
 * unless that would fail in turn (PLN-010).
 */
function hasZeroArgumentConstructor(
  target: { facet: SymbolFacet; fqn: string },
  context: EmitContext,
  seen = new Set<string>(),
): boolean {
  if (target.facet.ir.kind !== IRDeclKind.Class || seen.has(target.fqn)) return true;
  seen.add(target.fqn);
  const declaration = target.facet.ir as IRClass;
  const plan = constructorPlan(declaration, context, target.fqn);
  if (!plan.forbidden) {
    const first = plan.callable[0];
    return !first || first.parameters.every((parameter) => parameter.isOptional || parameter.isRest);
  }
  if (!declaration.extends) return true;
  const parent = heritageTarget(declaration.extends, context);
  if (!parent || isFactoryOnly(parent, context)) return true;
  return hasZeroArgumentConstructor(parent, context, seen);
}

/**
 * Whether a superclass is written as factories only (HD-27): its real path is not
 * an `@JS` path, and it can be constructed.
 */
function isFactoryOnly(target: { facet: SymbolFacet; fqn: string }, context: EmitContext): boolean {
  if (target.facet.ir.kind !== IRDeclKind.Class) return false;
  const segments = jsSegments(target.facet, { ...context, currentFQN: target.fqn });
  return !isExpressiblePath(segments) && !constructorPlan(target.facet.ir as IRClass, context, target.fqn).forbidden;
}

function typeArguments(typeParams: IRClass["typeParams"]): string {
  return typeParams.length > 0
    ? `<${typeParams.map((parameter) => dartName(parameter)).join(", ")}>`
    : "";
}

function appendExtension(
  lines: string[],
  name: string,
  typeParams: string,
  typeArgs: string,
  members: string[],
): void {
  if (members.length === 0) return;
  lines.push(`extension ${name}Extension${typeParams} on ${name}${typeArgs} {`, ...members, "}");
}

interface BagField {
  name: string;
  type: string;
  required: boolean;
}

/**
 * Named parameters of the `@anonymous` object-literal factory (js_facade_gen
 * §3.3/§3.5, `E-07`), own properties first then inherited ones. Returns
 * undefined when the interface is not a property bag. Renamed and computed
 * properties are omitted: the factory's parameter names become JavaScript
 * keys, so they must be the exact spelling.
 */
function propertyBag(
  declaration: IRInterface,
  context: EmitContext,
  seen = new Set<IRInterface>(),
): { fields: BagField[]; omitted: string[] } | undefined {
  if (seen.has(declaration)) return { fields: [], omitted: [] };
  seen.add(declaration);
  if (
    declaration.methods.some((method) => !method.isStatic) ||
    declaration.callSignatures.length > 0 ||
    declaration.constructSignatures.length > 0
  ) {
    return undefined;
  }
  const fields: BagField[] = [];
  const omitted: string[] = [];
  for (const property of declaration.properties) {
    if (property.isStatic) continue;
    if (isComputed(property) || isRenamed(property)) {
      omitted.push(property.name);
      continue;
    }
    fields.push({
      name: dartName(property),
      type: property.isOptional
        ? nullableType(property.type, context)
        : emitType(property.type, context),
      required: !property.isOptional,
    });
  }
  for (const parent of declaration.extends) {
    const target = heritageTarget(parent, context);
    // A host or unresolved parent (`extends Array<T>`) is not an object
    // literal, so a literal factory would construct the wrong thing (§14.5).
    if (!target || target.facet.ir.kind !== IRDeclKind.Interface) return undefined;
    const parentIR = target.facet.ir as IRInterface;
    const inherited = propertyBag(
      parentIR,
      withSubstitution(context, parentIR.typeParams, parent.genericArgs, context),
      seen,
    );
    if (!inherited) return undefined;
    for (const field of inherited.fields) {
      if (!fields.some((existing) => existing.name === field.name)) fields.push(field);
    }
    omitted.push(...inherited.omitted);
  }
  return { fields, omitted };
}

export function emitInterface(
  facet: SymbolFacet,
  context: EmitContext,
): EmittedDeclaration {
  const declaration = facet.ir as IRInterface;
  const name = dartName(declaration);
  const inner = withTypeParams(context, declaration.typeParams);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  const typeArgs = typeArguments(declaration.typeParams);
  const hasRuntimeBinding = facet.namespace === "both";

  // §3.6/§3.7: a callable interface is a function typedef — unless it refers
  // to itself, which no Dart typedef may; then it stays a class with `call`.
  if (isCallableOnly(declaration, facet) && !typedefCycle(facet, context)) {
    const signatures = declaration.callSignatures;
    if (signatures.length === 1) {
      const signature = signatures[0];
      const fnContext = withTypeParams(inner, signature.typeParams);
      return {
        lines: [
          ...docs(declaration),
          `typedef ${name}${typeParams} = ${emitType(signature.returnType, fnContext)} Function${emitTypeParams(signature.typeParams, fnContext)}(${formatParameters(signature.parameters, fnContext)});`,
        ],
        diagnostics: [],
      };
    }
    return {
      lines: [
        ...docs(declaration),
        `/// Overloaded TypeScript call signatures; Dart function types cannot overload.`,
        `typedef ${name}${typeParams} = Function;`,
      ],
      diagnostics: [],
    };
  }

  const segments = jsSegments(facet, context);
  const viaJsUtil = !isExpressiblePath(segments);
  const path = viaJsUtil ? typingPath(facet, context) : segments.join(".");
  const heritage = computeHeritage(
    declaration.extends,
    structuralConformances(declaration, inner),
    inner,
    false,
  );
  const sink: MemberSink = { body: [], extension: [], topLevel: [] };
  const scoped = memberContext(declaration, inner);

  const constructorDiagnostics: EmitDiagnostic[] = [];
  if (hasRuntimeBinding) {
    const owner: ConstructorOwner = { name, fqn: context.currentFQN, typeParams: declaration.typeParams };
    const emitted = constructorLines(
      name,
      owner,
      declaration.constructSignatures,
      scoped.context,
      false,
      viaJsUtil
        ? {
            sink,
            owner: { ownerDartName: name, ownerSegments: segments, context: scoped.context },
            type: `${name}${typeArgs}`,
          }
        : undefined,
    );
    sink.body.push(...emitted.lines);
    constructorDiagnostics.push(...emitted.diagnostics);
  } else {
    const bag = propertyBag(declaration, scoped.context);
    // An empty interface has nothing to construct (§3.1).
    if (bag && bag.fields.length + bag.omitted.length > 0) {
      const params = bag.fields.map(
        (field) => `${field.required ? "required " : ""}${field.type} ${field.name}`,
      );
      if (bag.omitted.length > 0) {
        sink.body.push(...commentLines("//", `Not settable through the factory: ${bag.omitted.join(", ")}`, "  "));
      }
      sink.body.push(
        `  external factory ${name}(${params.length > 0 ? `{${params.join(", ")}}` : ""});`,
      );
    }
  }
  const options: MemberOptions = {
    ownerDartName: name,
    ownerJsPath: path,
    ownerSegments: segments,
    staticsViaJsUtil: viaJsUtil,
    context: scoped.context,
    inherited: scoped.inherited,
    staticContext: staticContextOf(declaration.typeParams, scoped.context),
  };
  emitMembers(declaration, sink, options);
  // §3.8: a call signature alongside members becomes a `call` method. Dart
  // cannot overload, so only the first is bound.
  const [firstCall, ...otherCalls] = declaration.callSignatures;
  const hasCallMember = scoped.context.shadowed?.has("call");
  if (firstCall && !hasCallMember) {
    const fnContext = withTypeParams(scoped.context, firstCall.typeParams);
    sink.body.push(
      `  external ${emitType(firstCall.returnType, fnContext)} call${emitTypeParams(firstCall.typeParams, fnContext)}(${formatParameters(firstCall.parameters, fnContext)});`,
    );
    if (otherCalls.length > 0) {
      sink.body.push(`  // ${otherCalls.length} further call signature(s) omitted: Dart methods cannot overload.`);
    }
  }
  emitIndexSignatures(declaration.indexSignatures, sink, scoped.context);

  // `@anonymous` says the value is an object literal. A type-only interface
  // with a construct signature describes a constructor function instead, which
  // Dart cannot call through a type: it is bound as an opaque class at its own
  // path and the dropped construction is reported (HD-11). Without
  // `@anonymous` dart2js's native-name rule applies to it like any bound class.
  const constructible = hasRuntimeBinding ? undefined : constructSignatureOwner(declaration, scoped.context);
  const header = hasRuntimeBinding || constructible ? [jsAnnotation(path)] : ["@JS()", "@anonymous"];
  const opening = `abstract class ${name}${typeParams}${heritageText(heritage)}`;
  const lines = [
    ...docs(declaration),
    ...droppedHeritageComment(heritage),
    ...header,
    ...(sink.body.length === 0 ? [`${opening} {}`] : [`${opening} {`, ...sink.body, "}"]),
  ];
  appendExtension(lines, name, typeParams, typeArgs, sink.extension);
  lines.push(...sink.topLevel);
  return {
    lines,
    diagnostics: [
      ...heritage.dropped.map((text) => ({
        code: "HERITAGE_DROPPED" as const,
        name,
        message: `${name}: ${text} has no Dart class to inherit from`,
      })),
      ...constructorDiagnostics,
      ...(constructible
        ? [{
            code: "CONSTRUCT_SIGNATURE_UNSUPPORTED" as const,
            name,
            message:
              constructible === declaration
                ? `${name}: its construct signature is not bound; Dart cannot call a constructor through a type, so ${name} is an opaque class`
                : `${name}: the construct signature it inherits from ${constructible.name} is not bound; Dart cannot call a constructor through a type, so ${name} is an opaque class`,
          }]
        : []),
      ...(hasRuntimeBinding || constructible ? nativeConflict(path, name) : []),
    ],
  };
}

/**
 * The interface that supplies a construct signature to `declaration`: itself,
 * or the nearest interface it extends that has one (TypeScript inherits
 * construct signatures through `extends`). Undefined when there is none.
 */
function constructSignatureOwner(
  declaration: IRInterface,
  context: EmitContext,
  seen = new Set<IRInterface>(),
): IRInterface | undefined {
  if (declaration.constructSignatures.length > 0) return declaration;
  if (seen.has(declaration)) return undefined;
  seen.add(declaration);
  for (const parent of declaration.extends) {
    const target = heritageTarget(parent, context);
    if (target?.facet.ir.kind !== IRDeclKind.Interface) continue;
    const owner = constructSignatureOwner(target.facet.ir as IRInterface, context, seen);
    if (owner) return owner;
  }
  return undefined;
}

/** The element type of a rest parameter (`...parts: string[]`), `any` when unknown. */
function restOf(parameter: IRParameter): IRType {
  const type = parameter.type;
  if (type.kind === TypeKind.Array && type.elementType) return type.elementType;
  if (
    type.kind === TypeKind.TypeReference &&
    (type.name === "Array" || type.name === "ReadonlyArray") &&
    type.genericArgs?.length === 1
  ) {
    return type.genericArgs[0];
  }
  return { kind: TypeKind.Any, name: "any", isNullable: false };
}

/** A local variable name that no parameter of the member uses. */
function freshName(base: string, taken: ReadonlySet<string>): string {
  let name = base;
  for (let suffix = 2; taken.has(name); suffix++) name = `${base}${suffix}`;
  return name;
}

/**
 * Builds a typed Dart list from the JavaScript array `js_util` returns, or is
 * undefined when `type` needs none (not a list, or a list of `dynamic`).
 *
 * Why: an array that comes from JavaScript is a `List<dynamic>` to dart2js, and
 * `getProperty<List<String>>` on it fails the cast at run time (HD-23). The
 * array is requested as `List<dynamic>` and copied with `List<E>.from`, which
 * checks each element and yields a real, correctly typed JavaScript array: a
 * `List.cast` view would also read, but it is not a JavaScript array, so
 * handing it back to JavaScript (an argument, a setter) would pass an opaque
 * Dart object. The price is that the list is a snapshot, not the live array.
 * Nested lists are converted level by level.
 */
function typedList(
  type: IRType,
  context: EmitContext,
  taken: ReadonlySet<string>,
): ((expression: string) => string) | undefined {
  const shape = listElementOf(type, context);
  if (!shape) return undefined;
  const elementText = emitType(shape.element, shape.context);
  if (isTopLike(elementText, shape.context)) return undefined;
  const list = coreName("List", context);
  const item = freshName("item", taken);
  const inner = typedList(shape.element, shape.context, new Set([...taken, item]));
  if (!inner) return (expression) => `${list}<${elementText}>.from(${expression})`;
  const guarded = typeAdmitsNull(shape.element, shape.context) ? `${item} == null ? null : ` : "";
  return (expression) =>
    `<${elementText}>[for (final ${item} in ${expression}) ${guarded}${inner(item)}]`;
}

/**
 * A read of a member through `js_util`: `call(requested)` is the call asking
 * for `requested`. Lists are requested as `List<dynamic>` and converted
 * (`typedList`); everything else is requested as the member's own type.
 */
function typedRead(
  type: IRType,
  text: string,
  context: EmitContext,
  call: (requested: string) => string,
  taken: ReadonlySet<string>,
): { expression: string } | { statements: string[] } {
  const convert = typedList(type, context, taken);
  if (!convert) return { expression: call(text) };
  const requested = `${coreName("List", context)}<dynamic>`;
  if (!text.endsWith("?") && !typeAdmitsNull(type, context)) {
    return { expression: convert(call(requested)) };
  }
  const raw = freshName("raw", taken);
  return {
    statements: [
      `final ${raw} = ${call(`${requested}?`)};`,
      `return ${raw} == null ? null : ${convert(raw)};`,
    ],
  };
}

/** What every Dart object declares: an extension cannot declare a member of these names. */
const OBJECT_MEMBERS: ReadonlySet<string> = new Set(["hashCode", "noSuchMethod", "runtimeType", "toString"]);

/** The `js_util` functions an augmentation body calls by their bare names. */
const JS_UTIL_FUNCTIONS = ["callMethod", "getProperty", "setProperty"] as const;

/**
 * Where a member bound through `js_util` is written (HD-22, HD-26): its
 * indentation, the Dart expression for the JavaScript object it reads (`this`
 * in an extension, the owner's object for a static), the type scope its types
 * are written in, and the three `js_util` functions it calls, as import tokens.
 */
interface JsUtilSite {
  indent: string;
  receiver: string;
  scope: EmitContext;
  getProperty: string;
  setProperty: string;
  callMethod: string;
}

/**
 * The Dart expression for a static or enum member's owner (the class or enum
 * object), written once as a top-level getter of the owner's library, `_Owner$object`
 * (HD-26). The path is the owner's real one: through `--js-root` and the export
 * routes (HD-17) where there are any. When a segment is not a plain identifier
 * (a class exported as `"d-alias"`), the object is read from the longest valid
 * prefix by `js_util` (HD-27).
 */
function ownerObject(
  sink: { topLevel: string[]; ownerObject?: string },
  owner: { ownerDartName: string; ownerSegments: readonly string[]; context: EmitContext },
): string {
  if (sink.ownerObject) return sink.ownerObject;
  sink.ownerObject = objectAt(sink.topLevel, `_${owner.ownerDartName}$object`, owner.ownerSegments, owner.context);
  return sink.ownerObject;
}

/**
 * A Dart expression for the JavaScript object at `segments`: a top-level getter
 * named `name` bound by `@JS` when every segment is an identifier, otherwise the
 * longest valid prefix bound that way and the rest read key by key with
 * `js_util`. No segments is the global object itself.
 */
function objectAt(
  topLevel: string[],
  name: string,
  segments: readonly string[],
  context: EmitContext,
): string {
  if (segments.length === 0) return context.plan.importName("package:js/js_util.dart", "globalThis");
  context.plan.declare(name);
  let valid = 0;
  while (valid < segments.length && isPathSegment(segments[valid])) valid++;
  if (valid === segments.length) {
    topLevel.push(jsAnnotation(segments.join(".")), `external Object get ${name};`);
    return name;
  }
  const getProperty = context.plan.importName("package:js/js_util.dart", "getProperty");
  let object: string;
  if (valid > 0) {
    object = `${name}$root`;
    context.plan.declare(object);
    topLevel.push(jsAnnotation(segments.slice(0, valid).join(".")), `external Object get ${object};`);
  } else {
    object = context.plan.importName("package:js/js_util.dart", "globalThis");
  }
  for (const segment of segments.slice(valid)) object = `${getProperty}<Object>(${object}, ${dartString(segment)})`;
  topLevel.push(`Object get ${name} => ${object};`);
  return name;
}

function jsUtilSite(context: EmitContext, scope: EmitContext, indent: string, receiver: string): JsUtilSite {
  return {
    indent,
    receiver,
    scope,
    getProperty: context.plan.importName("package:js/js_util.dart", "getProperty"),
    setProperty: context.plan.importName("package:js/js_util.dart", "setProperty"),
    callMethod: context.plan.importName("package:js/js_util.dart", "callMethod"),
  };
}

/** A getter reading `binding`'s exact key; a list is converted to a typed one (`typedRead`). */
function jsUtilGetter(
  site: JsUtilSite,
  name: string,
  binding: IRBindingName,
  type: IRType | undefined,
  text: string,
  doc: { jsDoc?: string },
  key = jsName(binding),
): string[] {
  const call = (requested: string) => `${site.getProperty}<${requested}>(${site.receiver}, ${dartString(key)})`;
  // An enum member has no IR type, only the value type its members share: never a list.
  const read = type ? typedRead(type, text, site.scope, call, new Set()) : { expression: call(text) };
  const header = `${site.indent}${text} get ${name}`;
  return [
    ...docs(doc, site.indent),
    ...("expression" in read
      ? [`${header} => ${read.expression};`]
      : [`${header} {`, ...read.statements.map((line) => `${site.indent}  ${line}`), `${site.indent}}`]),
  ];
}

function jsUtilSetter(
  site: JsUtilSite,
  name: string,
  binding: IRBindingName,
  type: string,
  parameter: string,
  key = jsName(binding),
): string {
  return `${site.indent}set ${name}(${type} ${parameter}) => ${site.setProperty}(${site.receiver}, ${dartString(key)}, ${parameter});`;
}

/**
 * The parameters of a `js_util` call's Dart wrapper. Rest parameters are
 * polyfilled as optional positionals (`E-31`); a wrapper has a body, so an
 * optional parameter must admit null. `required` is how many leading names are
 * always passed; the rest are dropped from the call when unset.
 */
function jsUtilParameters(
  parameters: readonly IRParameter[],
  scope: EmitContext,
): { text: string; names: string[]; required: number } {
  const requiredParameters: string[] = [];
  const optionalParameters: string[] = [];
  const names: string[] = [];
  const allocated = signatureParameterNames(parameters);
  parameters.forEach((parameter, position) => {
    if (parameter.isRest) {
      const element = restOf(parameter);
      for (const name of allocated[position]) {
        names.push(name);
        optionalParameters.push(`${nullableType(element, scope)} ${name}`);
      }
      return;
    }
    const name = allocated[position][0];
    names.push(name);
    if (parameter.isOptional || optionalParameters.length > 0) {
      optionalParameters.push(`${nullableType(parameter.type, scope)} ${name}`);
    } else {
      requiredParameters.push(`${emitType(parameter.type, scope)} ${name}`);
    }
  });
  const text = [
    ...(requiredParameters.length > 0 ? [requiredParameters.join(", ")] : []),
    ...(optionalParameters.length > 0 ? [`[${optionalParameters.join(", ")}]`] : []),
  ].join(", ");
  return { text, names, required: requiredParameters.length };
}

/**
 * A method calling `key` on the receiver. Rest parameters are polyfilled as
 * optional positionals (`E-31`); the arguments are collected in order and
 * trailing unset optionals dropped, because JavaScript must see exactly the
 * arguments given. The method has a body here, so an optional parameter must
 * admit null.
 */
function jsUtilMethod(
  site: JsUtilSite,
  name: string,
  method: JsUtilCallable,
  key: string,
): string[] {
  const { indent } = site;
  const inner = withTypeParams(site.scope, method.typeParams);
  const returnType = emitType(method.returnType, inner);
  const { text: parameters, names, required } = jsUtilParameters(method.parameters, inner);
  const signature = `${returnType} ${name}${emitTypeParams(method.typeParams, inner)}(${parameters})`;
  const returns = method.returnType.kind === TypeKind.Void ? "" : "return ";
  const call = (requested: string) => `${site.callMethod}<${requested}>(${site.receiver}, ${dartString(key)}, `;
  // A parameter can be called `args` too: the collected list must not take its name.
  const args = freshName("args", new Set(names));
  const taken = new Set([...names, args]);
  const lines = [...docs(method, indent)];
  if (required === names.length) {
    const read = typedRead(
      method.returnType,
      returnType,
      inner,
      (requested) => `${call(requested)}[${names.join(", ")}])`,
      taken,
    );
    if ("expression" in read) lines.push(`${indent}${signature} => ${read.expression};`);
    else lines.push(`${indent}${signature} {`, ...read.statements.map((line) => `${indent}  ${line}`), `${indent}}`);
  } else {
    const read = typedRead(method.returnType, returnType, inner, (requested) => `${call(requested)}${args})`, taken);
    lines.push(
      `${indent}${signature} {`,
      `${indent}  final ${args} = <Object?>[${names.join(", ")}];`,
      `${indent}  while (${args}.length > ${required} && ${args}.last == null) {`,
      `${indent}    ${args}.removeLast();`,
      `${indent}  }`,
      ...("expression" in read
        ? [`${indent}  ${returns}${read.expression};`]
        : read.statements.map((line) => `${indent}  ${line}`)),
      `${indent}}`,
    );
  }
  return lines;
}

/** What `jsUtilMethod` reads of a method or a function. */
type JsUtilCallable = Pick<IRMethod, "typeParams" | "parameters" | "returnType" | "jsDoc">;

/**
 * A global declaration that adds members to a lib type the backend lowers to a
 * Dart SDK type, or to the generated `JSDate` for `Date` (HD-22, HD-23, HD-24):
 *
 *     interface Window { myProp: string; ping(n?: number): boolean }
 *     interface Array<T> { second(): T }
 *
 * merges with the host library's declaration in TypeScript. Dart cannot reopen
 * an SDK class, so the members become an extension on it (`extension
 * ArrayAugment<T> on List<T>`), reaching the JavaScript object through
 * `js_util` because an SDK type is not an interop class. The type itself stays
 * the SDK's everywhere (`ProgramIndex`). The declaration is an interface, or
 * the class the semantic pass made from the interface and its value companion
 * (`declare var Window: { new (): Window; … }`), whose static members and
 * constructors are reported with the rest. What an extension cannot carry
 * (call, construct and index signatures, statics, heritage, computed names) is
 * reported, one diagnostic each.
 */
export function emitAugmentation(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRInterface | IRClass;
  const mapped = sdkMapping(declaration.hostAugmentation!)!;
  const name = `${dartName(declaration)}Augment`;
  const diagnostics: EmitDiagnostic[] = [];
  // Where the extended type comes from, for messages: `Window (dart:html)`, or
  // the `JSDate` the backend generates.
  const mappedLabel =
    mapped.library === GENERATED_LIBRARY ? `${mapped.name} (generated)` : `${mapped.name} (${mapped.library})`;
  const unsupported = (what: string) =>
    diagnostics.push({
      code: "AUGMENTATION_MEMBER_UNSUPPORTED",
      name: declaration.name,
      message: `${declaration.name}: ${what} cannot be added to ${mappedLabel} and is not bound`,
    });

  // The extension's own members are in scope in its body, so a member named
  // like a dart:core type, or like a `js_util` function the body calls, must
  // not capture its uses there. An extension also cannot declare what every
  // Dart object already does (`toString`), so those members are reported.
  const memberNames = new Set<string>();
  const members = [
    ...declaration.properties,
    ...declaration.getAccessors,
    ...declaration.setAccessors,
    ...declaration.methods,
  ].filter((member) => !isComputed(member) && !member.isStatic);
  const ofObject = (member: IRBindingName) => OBJECT_MEMBERS.has(dartName(member));
  for (const member of members) if (!ofObject(member)) memberNames.add(dartName(member));
  for (const name of JS_UTIL_FUNCTIONS) if (memberNames.has(name)) context.plan.declare(name);
  const scope: EmitContext = { ...withTypeParams(context, declaration.typeParams), shadowed: memberNames };

  // The SDK type's own type arguments are the leading type parameters of the
  // lib type (`Array<T>` → `List<T>`); a platform class has none, and then the
  // type parameters only serve the members' signatures.
  const typeArguments = Array.from({ length: mapped.typeArgs }, (_, index) => {
    const parameter = declaration.typeParams[index];
    return parameter ? (parameter.dartName ?? parameter.name) : "dynamic";
  });
  const sdkType =
    mapped.library === GENERATED_LIBRARY
      ? dateSupport(context)
      : mapped.library === "dart:core"
        ? coreName(mapped.name, context)
        : context.plan.importName(mapped.library, mapped.name);
  const receiver = typeArguments.length > 0 ? `${sdkType}<${typeArguments.join(", ")}>` : sdkType;

  const site = jsUtilSite(context, scope, "  ", "this");

  const body: string[] = [];
  const declaredByObject = (member: IRBindingName) => {
    if (!ofObject(member)) return false;
    unsupported(`member ${jsName(member)}, which every Dart object declares,`);
    return true;
  };
  for (const property of declaration.properties) {
    if (isComputed(property)) {
      unsupported(`computed member ${jsName(property)}`);
      continue;
    }
    if (property.isStatic) {
      unsupported(`static member ${jsName(property)}`);
      continue;
    }
    if (declaredByObject(property)) continue;
    const type = propertyType(property, scope);
    body.push(...jsUtilGetter(site, dartName(property), property, property.type, type, property));
    if (!property.isReadonly) body.push(jsUtilSetter(site, dartName(property), property, type, "value"));
  }
  for (const accessor of declaration.getAccessors) {
    if (isComputed(accessor) || accessor.isStatic) {
      unsupported(`${accessor.isStatic ? "static " : "computed "}accessor ${jsName(accessor)}`);
      continue;
    }
    if (declaredByObject(accessor)) continue;
    body.push(...jsUtilGetter(site, dartName(accessor), accessor, accessor.type, emitType(accessor.type, scope), accessor));
  }
  for (const accessor of declaration.setAccessors) {
    if (isComputed(accessor) || accessor.isStatic) {
      unsupported(`${accessor.isStatic ? "static " : "computed "}accessor ${jsName(accessor)}`);
      continue;
    }
    if (declaredByObject(accessor)) continue;
    body.push(
      jsUtilSetter(site, dartName(accessor), accessor, emitType(accessor.parameter.type, scope), parameterName(accessor.parameter)),
    );
  }
  for (const method of declaration.methods) {
    if (isComputed(method) || method.isStatic) {
      unsupported(`${method.isStatic ? "static " : "computed "}method ${jsName(method)}`);
      continue;
    }
    if (declaredByObject(method)) continue;
    body.push(...jsUtilMethod(site, dartName(method), method, jsName(method)));
  }
  if (declaration.kind === IRDeclKind.Class) {
    for (const constructor of declaration.constructors) {
      void constructor;
      unsupported("a construct signature");
    }
  } else {
    for (const signature of declaration.callSignatures) {
      void signature;
      unsupported("a call signature");
    }
    for (const signature of declaration.constructSignatures) {
      void signature;
      unsupported("a construct signature");
    }
  }
  for (const signature of declaration.indexSignatures) {
    void signature;
    unsupported("an index signature");
  }
  const heritage =
    declaration.kind === IRDeclKind.Class
      ? [declaration.extends, ...declaration.implements].filter((type): type is IRType => type !== undefined)
      : declaration.extends;
  if (heritage.length > 0) unsupported("an extends clause");

  const lines =
    body.length === 0
      ? commentLines("//", `${declaration.name} adds nothing Dart can express to ${mappedLabel}.`)
      : [
          ...commentLines(
            "///",
            `Members this project adds to \`${mapped.name}\` (${mapped.library === GENERATED_LIBRARY ? "generated" : mapped.library}), which TypeScript merges into the host type.`,
          ),
          `extension ${name}${emitTypeParams(declaration.typeParams, scope)} on ${receiver} {`,
          ...body,
          "}",
        ];
  return { lines, diagnostics };
}

export function emitFunction(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRFunction;
  const inner = withTypeParams(context, declaration.typeParams);
  const segments = jsSegments(facet, context);
  if (!isExpressiblePath(segments)) {
    // A function reached through a segment `@JS` cannot spell (HD-27): called on its parent object by key.
    const name = dartName(declaration);
    const topLevel: string[] = [];
    const object = objectAt(topLevel, `_${name}$object`, segments.slice(0, -1), context);
    const site = jsUtilSite(context, context, "", object);
    return {
      lines: [...jsUtilMethod(site, name, declaration, segments[segments.length - 1]), ...topLevel],
      diagnostics: [],
    };
  }
  return {
    lines: [
      ...docs(declaration),
      jsAnnotation(segments.join(".")),
      `external ${emitType(declaration.returnType, inner)} ${dartName(declaration)}${emitTypeParams(declaration.typeParams, inner)}(${formatParameters(declaration.parameters, inner)});`,
    ],
    diagnostics: [],
  };
}

/** Variables as getter/setter pairs; getter only for `const` (§1, `E-05`). */
export function emitVariable(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRVariable;
  const name = dartName(declaration);
  const type = emitType(declaration.type, context);
  const mutable = !declaration.isConst && declaration.declarationKind !== "const";
  const segments = jsSegments(facet, context);
  if (!isExpressiblePath(segments)) {
    // Read and written on its parent object by key (HD-27).
    const key = segments[segments.length - 1];
    const topLevel: string[] = [];
    const object = objectAt(topLevel, `_${name}$object`, segments.slice(0, -1), context);
    const site = jsUtilSite(context, context, "", object);
    return {
      lines: [
        ...jsUtilGetter(site, name, declaration, declaration.type, type, declaration, key),
        ...(mutable ? [jsUtilSetter(site, name, declaration, type, "value", key)] : []),
        ...topLevel,
      ],
      diagnostics: [],
    };
  }
  const annotation = jsAnnotation(segments.join("."));
  const lines = [...docs(declaration), annotation, `external ${type} get ${name};`];
  if (mutable) lines.push(annotation, `external set ${name}(${type} value);`);
  return { lines, diagnostics: [] };
}

export function emitTypeAlias(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRTypeAlias;
  const name = dartName(declaration);
  const inner = withTypeParams(context, declaration.typeParams);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  if (declaration.type.kind === TypeKind.Unsupported) {
    const original = declaration.type.originalText;
    return {
      lines: [
        ...docs(declaration),
        ...(original ? commentLines("///", `Unrepresentable in Dart: ${codeSpan(original)}`) : []),
        `typedef ${name}${typeParams} = dynamic;`,
      ],
      diagnostics: [],
    };
  }
  // A typedef may not refer to itself, directly or through other typedefs;
  // TypeScript's recursive aliases have no Dart spelling.
  if (typedefCycle(facet, context)) {
    const original = declaration.type.originalText ?? declaration.name;
    return {
      lines: [
        ...docs(declaration),
        ...commentLines("///", `Recursive TypeScript alias ${codeSpan(original)}; Dart typedefs cannot refer to themselves.`),
        `typedef ${name}${typeParams} = dynamic;`,
      ],
      diagnostics: [],
    };
  }
  const unionDisplay = aliasUnionDisplay(declaration.type, inner);
  if (unionDisplay) {
    return {
      lines: [
        ...docs(declaration),
        ...commentLines("///", `A JavaScript union of ${codeSpan(unionDisplay)}; Dart has no union types.`),
        `typedef ${name}${typeParams} = dynamic;`,
      ],
      diagnostics: [],
    };
  }
  if (declaration.type.kind === TypeKind.Function) {
    // A named function typedef keeps parameter names (§5.12), and its nullability:
    // `((x: T) => void) | null` is `void Function(T x)?`, which use sites already
    // treat as admitting null (`aliasLowering`).
    const fn = declaration.type;
    const fnContext = withTypeParams(inner, fn.typeParams);
    return {
      lines: [
        ...docs(declaration),
        `typedef ${name}${typeParams} = ${fn.returnType ? emitType(fn.returnType, fnContext) : "void"} Function${emitTypeParams(fn.typeParams, fnContext)}(${formatParameters(fn.parameters ?? [], fnContext)})${fn.isNullable ? "?" : ""};`,
      ],
      diagnostics: [],
    };
  }
  const target = emitType(declaration.type, inner);
  return {
    lines: [...docs(declaration), `typedef ${name}${typeParams} = ${target};`],
    diagnostics: [],
  };
}

function enumMemberValue(member: IREnumMember): string | number | undefined {
  const initializer = member.initializer;
  if (initializer.kind === "number" || initializer.kind === "string") return initializer.value;
  return initializer.computedValue;
}

function dartLiteral(value: string | number): string | undefined {
  if (typeof value === "string") return dartString(value);
  if (!Number.isFinite(value)) return undefined;
  return Object.is(value, -0) ? "0" : String(value);
}

/**
 * Runtime enums are uninstantiable classes of static getters with one value
 * type (§7, `E-06`). Const enums have no runtime object, so their members are
 * compile-time constants instead (`P-16`).
 */
export function emitEnum(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IREnum;
  const name = dartName(declaration);
  const valueType = enumValueType(declaration);
  const diagnostics: EmitDiagnostic[] = [];
  const body: string[] = [];
  const topLevel: string[] = [];
  const segments = jsSegments(facet, context);
  // A route `@JS` cannot spell (HD-27): the annotation only types the enum, every member reads its object.
  const viaJsUtil = !isExpressiblePath(segments);
  const path = viaJsUtil ? typingPath(facet, context) : segments.join(".");

  if (declaration.isConst) {
    for (const member of declaration.members) {
      const value = enumMemberValue(member);
      const literal = value === undefined ? undefined : dartLiteral(value);
      if (literal === undefined) {
        body.push(...commentLines("//", `${member.name}: no compile-time value`, "  "));
        diagnostics.push({
          code: "CONST_ENUM_MEMBER_WITHOUT_VALUE",
          name,
          message: `${name}.${jsName(member)} has no compile-time value and is omitted`,
        });
        continue;
      }
      body.push(...docs(member, "  "), `  static const ${valueType} ${dartName(member)} = ${literal};`);
    }
    return {
      lines: [
        ...docs(declaration),
        "/// A TypeScript `const enum`: inlined at compile time, with no JavaScript object.",
        ...(body.length === 0 ? [`abstract class ${name} {}`] : [`abstract class ${name} {`, ...body, "}"]),
      ],
      diagnostics,
    };
  }

  const owner: MemberSink = { body: [], extension: [], topLevel };
  for (const member of declaration.members) {
    if (isRenamed(member) || viaJsUtil) {
      if (!viaJsUtil && isPathSegment(jsName(member))) {
        topLevel.push(
          jsAnnotation(`${path}.${jsName(member)}`),
          `external ${valueType} get ${name}_${dartName(member)};`,
        );
        continue;
      }
      // A key that is not a path segment (`light-blue`, `16`, `a.b`), or any member of an enum whose own path is
      // not an `@JS` path: read through the enum object (HD-26, HD-27).
      const accessor = `${name}_${dartName(member)}`;
      context.plan.declarePublic(accessor);
      const site = jsUtilSite(context, context, "", ownerObject(owner, { ownerDartName: name, ownerSegments: segments, context }));
      topLevel.push(...jsUtilGetter(site, accessor, member, undefined, valueType, {}));
      continue;
    }
    body.push(...docs(member, "  "), `  external static ${valueType} get ${dartName(member)};`);
  }
  return {
    lines: [
      ...docs(declaration),
      jsAnnotation(path),
      ...(body.length === 0 ? [`abstract class ${name} {}`] : [`abstract class ${name} {`, ...body, "}"]),
      ...topLevel,
    ],
    diagnostics,
  };
}

export function emitAnonymousDefault(facet: SymbolFacet): EmittedDeclaration {
  const kind = facet.ir.kind === IRDeclKind.Class ? "class" : "function";
  return {
    lines: [
      `// Skipped: anonymous default-exported ${kind}. It has no JavaScript name a package:js binding could address.`,
    ],
    diagnostics: [
      {
        code: "ANONYMOUS_DEFAULT_NOT_BOUND",
        name: "default",
        message: `Anonymous default-exported ${kind} is not addressable through package:js`,
      },
    ],
  };
}
