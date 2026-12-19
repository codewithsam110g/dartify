import { IRParameter, IRTypeParam } from "@ir/signature";
import { IRHostTypeIdentity, IRType, TypeKind } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import { isSupportToken, supportBase } from "../packagejs/library";
import { IMPORT_CLOSE, IMPORT_OPEN, IMPORT_SEP, SUPPORT_CLOSE, SUPPORT_OPEN } from "../packagejs/markers";
import { TypeTarget } from "../packagejs/program";
import { typedefCycle } from "../packagejs/typedefs";
import { blockComment, codeSpan, commentLines } from "../packagejs/text";
import type { EmitContext } from "../packagejs/types";
import { WEB_TYPES } from "./webTypes";
import { renderJSDate } from "./support";

/**
 * Type lowering for the `dart:js_interop` backend.
 *
 * Every type has two spellings. `text` is what a signature writes where Dart
 * values may stand: a JavaScript string is a Dart `String`, which
 * `dart:js_interop` converts at the boundary. `js` is the spelling where only a
 * JavaScript type may stand, a type argument of `JSArray`, `JSPromise` or a
 * generated extension type, whose type parameters are bounded by `JSAny?`:
 * there the same string is a `JSString`. The two differ only for `String`,
 * `num`, `bool` and `void`, and for typedefs that name one of them.
 *
 * What `dart:js_interop` accepts in an external signature, as dart2js checks it
 * (`dart analyze` does not): primitives (`String`, `num`, `int`, `double`,
 * `bool`, `void`, and their nullable forms), JavaScript types (`JSAny` and its
 * subtypes, `package:web` types, generated extension types) and type parameters
 * bounded by them. Not `Object`, `dynamic`, `List`, `Never`, or a Dart function
 * type: each lowers to its JavaScript counterpart here.
 */

/** The library that declares the JavaScript types. */
export const JS_INTEROP = "dart:js_interop";
export const JS_INTEROP_UNSAFE = "dart:js_interop_unsafe";
export const PACKAGE_WEB = "package:web/web.dart";

/** The context of the `dart:js_interop` backend: the shared one, plus what the library ends up needing. */
export interface JsEmitContext extends EmitContext {
  /** Set when a member binds through `dart:js_interop_unsafe`, which the library then imports. */
  needs: { unsafe: boolean };
  /** Alias FQNs currently being probed by `aliasLowering`, guarding against cyclic recursion. */
  visitingAliases?: ReadonlySet<string>;
}

export interface Emitted {
  text: string;
  /** The spelling where only a JavaScript type may stand (a type argument). */
  js: string;
  /** Already admits null: a use site adds no `?`. */
  admitsNull: boolean;
}

/** A `dart:js_interop` name, qualified when the library declares or imports another of that name. */
export function jsType(name: string, context: EmitContext): string {
  return context.plan.importName(JS_INTEROP, name);
}

/** A dart:core name, qualified through `dart:core` when a member in scope shadows it. */
export function core(name: string, context: EmitContext): string {
  return context.shadowed?.has(name) ? context.plan.importName("dart:core", name) : name;
}

function same(text: string, admitsNull = false): Emitted {
  return { text, js: text, admitsNull };
}

function nullable(base: Emitted, isNullable: boolean): Emitted {
  if (!isNullable || base.admitsNull) return base;
  return {
    text: `${base.text}?`,
    js: base.js.endsWith("?") ? base.js : `${base.js}?`,
    admitsNull: true,
  };
}

/** `JSAny?`: the top JavaScript type, used for `any`, `unknown` and every degradation. */
export function jsAny(context: EmitContext): Emitted {
  return same(`${jsType("JSAny", context)}?`, true);
}

function primitive(dart: string, js: string, context: EmitContext): Emitted {
  return { text: core(dart, context), js: jsType(js, context), admitsNull: false };
}

/**
 * The Dart text of every type parameter of a generic declaration instantiated
 * with `args`, in the declaration's own environment (see the package:js
 * backend's `instantiate`). Arguments are always JavaScript types here.
 */
function instantiate(
  typeParams: readonly IRTypeParam[],
  args: readonly IRType[] | undefined,
  argContext: EmitContext,
): { texts: string[]; scope: ReadonlyMap<string, string> } {
  const scope = new Map<string, string>();
  const texts = typeParams.map((parameter, index) => {
    const arg = args?.[index];
    const text = arg
      ? emit(arg, argContext).js
      : parameter.default
        ? emit(parameter.default, { ...argContext, scope: new Map(scope) }).js
        : jsAny(argContext).js;
    scope.set(parameter.name, text);
    return text;
  });
  return { texts, scope };
}

/** A context whose scope substitutes `typeParams` with emitted `args`. */
export function withSubstitution<T extends EmitContext>(
  context: T,
  typeParams: readonly IRTypeParam[] | undefined,
  args: readonly IRType[] | undefined,
  argContext: EmitContext,
): T {
  if (!typeParams || typeParams.length === 0) return context;
  const scope = new Map(context.scope);
  for (const [name, text] of instantiate(typeParams, args, argContext).scope) scope.set(name, text);
  return { ...context, scope };
}

/** Extends a scope with a declaration's type parameters. */
export function withTypeParams<T extends EmitContext>(
  context: T,
  typeParams: readonly IRTypeParam[] | undefined,
): T {
  if (!typeParams || typeParams.length === 0) return context;
  const scope = new Map(context.scope);
  for (const parameter of typeParams) scope.set(parameter.name, parameter.dartName ?? parameter.name);
  return { ...context, scope };
}

/**
 * `<T extends JSAny? /* extends Shape *\/>`. Every type parameter is bounded by
 * `JSAny?`, the TypeScript bound kept in a comment. A type parameter stands in
 * external signatures and as an argument of `JSArray` and the like, so it must
 * be a JavaScript type, and nothing narrower is safe: TypeScript checks a type
 * argument against its bound structurally, Dart nominally, and real
 * declarations pass arguments Dart cannot prove (a union alias for an `Event`
 * bound, an anonymous options shape for a named one), which Dart rejects in
 * the declarations themselves. An external member never uses the bound.
 */
export function emitTypeParams(typeParams: readonly IRTypeParam[] | undefined, context: EmitContext): string {
  if (!typeParams || typeParams.length === 0) return "";
  const any = jsAny(context).js;
  const parts = typeParams.map((parameter) => {
    const name = parameter.dartName ?? parameter.name;
    if (!parameter.constraint) return `${name} extends ${any}`;
    const original = parameter.constraint.originalText ?? parameter.constraint.name;
    return `${name} extends ${any} ${blockComment(`extends ${original}`)}`;
  });
  return `<${parts.join(", ")}>`;
}

export function emitType(type: IRType, context: EmitContext): string {
  return emit(type, context).text;
}

/** The spelling of `type` where only a JavaScript type may stand. */
export function emitJsType(type: IRType, context: EmitContext): string {
  return emit(type, context).js;
}

export function emitted(type: IRType, context: EmitContext): Emitted {
  return emit(type, context);
}

export function typeAdmitsNull(type: IRType, context: EmitContext): boolean {
  return emit(type, context).admitsNull;
}

function emit(type: IRType, context: EmitContext): Emitted {
  switch (type.kind) {
    case TypeKind.Any:
    case TypeKind.Unknown:
    case TypeKind.Never:
    case TypeKind.Null:
    case TypeKind.Undefined:
      return jsAny(context);
    case TypeKind.Void:
      return { text: "void", js: jsAny(context).js, admitsNull: true };
    case TypeKind.String:
    case TypeKind.StringLiteral:
      return nullable(primitive("String", "JSString", context), type.isNullable);
    case TypeKind.Number:
    case TypeKind.NumberLiteral:
      return nullable(primitive("num", "JSNumber", context), type.isNullable);
    case TypeKind.Boolean:
    case TypeKind.BooleanLiteral:
      return nullable(primitive("bool", "JSBoolean", context), type.isNullable);
    case TypeKind.BigInt:
      return nullable(same(jsType("JSBigInt", context)), type.isNullable);
    case TypeKind.Object:
      return nullable(same(jsType("JSObject", context)), type.isNullable);
    case TypeKind.Array:
      return nullable(same(`${jsType("JSArray", context)}<${emit(type.elementType!, context).js}>`), type.isNullable);
    case TypeKind.Tuple:
      return nullable(tuple(type, context), type.isNullable);
    case TypeKind.Function:
      return nullable(same(jsType("JSFunction", context)), type.isNullable);
    case TypeKind.Union:
      return union(type, context);
    case TypeKind.Intersection:
      return intersection(type, context);
    case TypeKind.TypeReference:
      return reference(type, context);
    case TypeKind.Unsupported:
      return fallback(
        context,
        "Unrepresentable",
        type.originalText ?? type.unsupportedReason ?? "unknown",
        `Unrepresentable in Dart: ${codeSpan(type.originalText ?? "unknown")}`,
      );
    default:
      return fallback(
        context,
        "Unrepresentable",
        type.originalText ?? type.kind,
        `Unrepresentable in Dart: ${codeSpan(type.originalText ?? type.kind)}`,
      );
  }
}

function tuple(type: IRType, context: EmitContext): Emitted {
  const members = (type.tupleTypes ?? []).map((member) => emit(member, context).js);
  const unique = [...new Set(members)];
  const element = unique.length === 1 ? unique[0] : jsAny(context).js;
  return same(`${jsType("JSArray", context)}<${element}>`);
}

/**
 * How many optional positional parameters stand in for a rest parameter, as in
 * the package:js backend: `dart:js_interop` omits unpassed optionals, so
 * JavaScript sees exactly the arguments given.
 */
export const REST_ARITY = 5;

export function restElement(parameter: IRParameter, context: EmitContext): string {
  const type = parameter.type;
  if (type.kind === TypeKind.Array && type.elementType) return emit(type.elementType, context).text;
  if (
    type.kind === TypeKind.TypeReference &&
    (type.name === "Array" || type.name === "ReadonlyArray") &&
    type.genericArgs?.length === 1
  ) {
    return emit(type.genericArgs[0], context).text;
  }
  return jsAny(context).text;
}

type UnionShape =
  | { kind: "single"; emitted: Emitted }
  | { kind: "degraded"; members: string[]; display: string };

function unionShape(type: IRType, context: EmitContext): UnionShape {
  const members = type.unionTypes ?? [];
  const hasVoid = members.some((member) => member.kind === TypeKind.Void);
  const empty = (member: IRType) =>
    member.kind === TypeKind.Void || member.kind === TypeKind.Null || member.kind === TypeKind.Undefined;
  const concrete = members.filter((member) => !empty(member));
  if (concrete.length === 0) {
    return { kind: "single", emitted: hasVoid ? { text: "void", js: jsAny(context).js, admitsNull: true } : jsAny(context) };
  }
  const emittedMembers = concrete.map((member) => emit(member, context));
  const isNullable =
    type.isNullable || concrete.length < members.length || emittedMembers.some((member) => member.admitsNull);
  const unique = [...new Set(emittedMembers.map((member) => stripNullable(member.text)))];
  if (unique.length === 1) {
    const only = emittedMembers.find((member) => stripNullable(member.text) === unique[0])!;
    if (only.admitsNull && !only.text.endsWith("?")) return { kind: "single", emitted: only };
    return {
      kind: "single",
      emitted: nullable({ text: unique[0], js: stripNullable(only.js), admitsNull: false }, isNullable),
    };
  }
  if (unique.includes(jsAny(context).text.slice(0, -1))) return { kind: "single", emitted: jsAny(context) };
  // A union of arrays is an array of JavaScript values.
  if (concrete.every((member) => arrayElement(member))) {
    return { kind: "single", emitted: nullable(same(`${jsType("JSArray", context)}<${jsAny(context).js}>`), isNullable) };
  }
  const described = unique.map((text) => {
    if (!text.includes(SUPPORT_OPEN)) return plainText(text);
    const member = concrete.find((_, index) => stripNullable(emittedMembers[index].text) === text);
    return member?.originalText ?? member?.name ?? plainText(text);
  });
  return { kind: "degraded", members: described, display: described.join(" | ") };
}

function arrayElement(type: IRType): IRType | undefined {
  if (type.kind === TypeKind.Array) return type.elementType;
  if (
    type.kind === TypeKind.TypeReference &&
    (type.host?.qualifiedName === "Array" || type.host?.qualifiedName === "ReadonlyArray")
  ) {
    return type.genericArgs?.[0] ?? { kind: TypeKind.Any, name: "any", isNullable: false };
  }
  return undefined;
}

/** When an author's alias is itself a degraded union, the doc text for it (the alias is the named degradation). */
export function aliasUnionDisplay(type: IRType, context: EmitContext): string | undefined {
  if (type.kind !== TypeKind.Union) return undefined;
  const shape = unionShape(type, context);
  return shape.kind === "degraded" ? shape.display : undefined;
}

function union(type: IRType, context: EmitContext): Emitted {
  const shape = unionShape(type, context);
  if (shape.kind === "single") return shape.emitted;
  // A multi-member union is a named degradation to `JSAny?`, stated once.
  const any = jsAny(context).text;
  const token = context.plan.support({
    key: `union:${shape.display}`,
    base: unionBase(shape.members),
    dynamicLike: true,
    render: (name) => [
      ...commentLines("///", `A JavaScript union of ${codeSpan(shape.display)}; Dart has no union types.`),
      `typedef ${name} = ${any};`,
    ],
  });
  return same(token, true);
}

function unionBase(members: readonly string[]): string {
  const words = members.map((member) => supportBase("", member));
  const joined = words.join("Or");
  return joined.length > 60 ? `${words[0]}OrOther` : joined || "Union";
}

/** Emitted text with placeholder tokens reduced to bare names, for docs and keys. */
function plainText(text: string): string {
  return text
    .replace(new RegExp(`${IMPORT_OPEN}\\d+${IMPORT_SEP}([^${IMPORT_CLOSE}]+)${IMPORT_CLOSE}`, "g"), "$1")
    .replace(new RegExp(`${SUPPORT_OPEN}\\d+${SUPPORT_CLOSE}`, "g"), "…");
}

function stripNullable(text: string): string {
  return text.endsWith("?") ? text.slice(0, -1) : text;
}

/** `A & B` is an `A`: the first member, with the others in a comment. */
function intersection(type: IRType, context: EmitContext): Emitted {
  const members = (type.intersectionTypes ?? []).map((member) => emit(member, context));
  const unique = [...new Set(members.map((member) => member.text))];
  const first = members[0] ?? jsAny(context);
  const base = nullable(first, type.isNullable);
  if (unique.length <= 1) return base;
  const comment = [
    ...new Set(
      (type.intersectionTypes ?? []).map((member, index) =>
        members[index].text.includes(SUPPORT_OPEN) ? member.originalText ?? member.name : plainText(members[index].text),
      ),
    ),
  ].join("&");
  return { text: `${base.text} ${blockComment(comment)}`, js: base.js, admitsNull: base.admitsNull };
}

function reference(type: IRType, context: EmitContext): Emitted {
  // 1. Lexical type parameter: always a JavaScript type (bounded by `JSAny?`).
  if (!type.reference && !type.host) {
    const scoped = context.scope.get(type.name);
    if (scoped) {
      const admits = scoped.endsWith("?") || isSupportToken(scoped);
      return admits ? same(scoped, true) : nullable(same(scoped), type.isNullable);
    }
  }

  // 2. Linked project declaration.
  const target = type.reference?.resolvedFQN ? context.index.typeTarget(type.reference.resolvedFQN) : undefined;
  if (target?.kind === "enumValue") return nullable(enumValue(target.dartType, context), type.isNullable);
  if (target?.kind === "type") {
    const name =
      target.file !== context.file
        ? context.plan.siblingName(context.index.outputPathOfFile.get(target.file)!, target.dartName)
        : context.shadowed?.has(target.dartName) && context.outputPath
          ? context.plan.siblingName(context.outputPath, target.dartName)
          : target.dartName;
    const args = padTypeArguments(type.genericArgs ?? [], target.typeParams, context);
    if (target.facet.ir.kind === "typeAlias") {
      const seen = new Set((context as JsEmitContext).visitingAliases);
      const lowering = aliasLowering(target, type.genericArgs, context, seen);
      const text = `${name}${args}`;
      // An alias of a Dart primitive (`type Id = string` is `typedef Id = String;`)
      // cannot be a type argument: there it is spelled as the JavaScript type.
      const js = lowering.js ?? text;
      if (lowering.admitsNull) return { text, js: js.endsWith("?") ? js : `${js}?`, admitsNull: true };
      return nullable({ text, js, admitsNull: false }, type.isNullable);
    }
    return nullable(same(`${name}${args}`), type.isNullable);
  }

  // 3. Host environment type, also a platform type the project only adds members to.
  const hostIdentity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (hostIdentity) return host(type, hostIdentity, context);

  // 4. A project reference the linker could not resolve.
  const written = type.reference?.writtenName ?? type.name;
  return fallback(
    context,
    "",
    written,
    `Unresolved TypeScript reference ${codeSpan(type.originalText ?? written)}; its declaration is not part of this build.`,
  );
}

function enumValue(dartType: "num" | "String" | "Object", context: EmitContext): Emitted {
  if (dartType === "num") return primitive("num", "JSNumber", context);
  if (dartType === "String") return primitive("String", "JSString", context);
  return jsAny(context);
}

/** What an alias's right-hand side lowers to, as far as its use sites care. */
interface AliasLowering {
  admitsNull: boolean;
  /** The JavaScript spelling when it differs from the alias's own name (an alias of a primitive). */
  js?: string;
}

/**
 * Lowers the alias `target` names in its own environment, with the use site's
 * arguments substituted, to learn whether it admits null and whether it names
 * a Dart primitive. The probe's emission registers nothing that survives: a
 * support declaration whose token never reaches the body is dropped by
 * `LibraryPlan.finish`, and an unused import token is never written.
 */
function aliasLowering(
  target: Extract<TypeTarget, { kind: "type" }>,
  args: readonly IRType[] | undefined,
  context: EmitContext,
  seen: Set<string>,
): AliasLowering {
  if (seen.has(target.fqn) || typedefCycle(target.facet, context)) return { admitsNull: true };
  seen.add(target.fqn);
  const alias = target.facet.ir as IRTypeAlias;
  if (alias.type.kind === TypeKind.Function) return { admitsNull: alias.type.isNullable };
  if (aliasUnionDisplay(alias.type, withTypeParams(context, target.typeParams))) return { admitsNull: true };
  const base: JsEmitContext = { ...(context as JsEmitContext), scope: new Map(), visitingAliases: seen };
  const environment = withSubstitution(base, target.typeParams, args, context);
  const lowered = emit(alias.type, environment);
  return {
    admitsNull: lowered.admitsNull,
    ...(lowered.text !== lowered.js ? { js: lowered.js } : {}),
  };
}

/**
 * Applies TypeScript default type arguments at the use site; a reference
 * written with none stays raw (see the package:js backend).
 */
function padTypeArguments(args: readonly IRType[], typeParams: readonly IRTypeParam[], context: EmitContext): string {
  if (typeParams.length === 0 || args.length === 0) return "";
  return `<${instantiate(typeParams, args, context).texts.join(", ")}>`;
}

const DOM_LIBRARY = /^lib\.(dom|webworker)/;
const ES_LIBRARY = /^lib\.(es|dom|webworker|scripthost|decorators)/;

/** ECMAScript lib types with a `dart:js_interop` type of their own. */
const JS_TYPES: ReadonlyMap<string, string> = new Map([
  ["Object", "JSObject"],
  ["Function", "JSFunction"],
  ["CallableFunction", "JSFunction"],
  ["NewableFunction", "JSFunction"],
  ["ArrayBuffer", "JSArrayBuffer"],
  ["DataView", "JSDataView"],
  ["Int8Array", "JSInt8Array"],
  ["Uint8Array", "JSUint8Array"],
  ["Uint8ClampedArray", "JSUint8ClampedArray"],
  ["Int16Array", "JSInt16Array"],
  ["Uint16Array", "JSUint16Array"],
  ["Int32Array", "JSInt32Array"],
  ["Uint32Array", "JSUint32Array"],
  ["Float32Array", "JSFloat32Array"],
  ["Float64Array", "JSFloat64Array"],
  ["Symbol", "JSSymbol"],
  ["BigInt", "JSBigInt"],
]);

/** The library name of the support type the backend generates for a JavaScript `Date`. */
export const GENERATED_LIBRARY = "dart_bindgen:generated";

/** The Dart type a host (lib) type lowers to, when it is a named type an extension can be declared on. */
export interface JsMapping {
  library: string;
  name: string;
  /** How many leading TypeScript type parameters are the Dart type's own (`Array<T>` → `JSArray<T>`). */
  typeArgs: number;
}

export function webMapping(identity: IRHostTypeIdentity): string | undefined {
  if (identity.family !== "typescript") return undefined;
  if (!WEB_TYPES.has(identity.qualifiedName)) return undefined;
  return identity.libraries.some((file) => DOM_LIBRARY.test(file)) ? identity.qualifiedName : undefined;
}

/**
 * The one lookup that decides which Dart type a lib type is, for heritage and
 * augmentations: a `dart:js_interop` type, the generated `JSDate`, or a
 * `package:web` type.
 */
export function jsMapping(identity: IRHostTypeIdentity): JsMapping | undefined {
  if (identity.family !== "typescript") return undefined;
  const name = identity.qualifiedName;
  const es = identity.libraries.length === 0 || identity.libraries.some((file) => ES_LIBRARY.test(file));
  if (es) {
    if (name === "Date") return { library: GENERATED_LIBRARY, name: "JSDate", typeArgs: 0 };
    if (name === "Array" || name === "ReadonlyArray") return { library: JS_INTEROP, name: "JSArray", typeArgs: 1 };
    if (name === "Promise") return { library: JS_INTEROP, name: "JSPromise", typeArgs: 1 };
    if (name === "String") return { library: JS_INTEROP, name: "JSString", typeArgs: 0 };
    if (name === "Number") return { library: JS_INTEROP, name: "JSNumber", typeArgs: 0 };
    if (name === "Boolean") return { library: JS_INTEROP, name: "JSBoolean", typeArgs: 0 };
    const js = JS_TYPES.get(name);
    if (js) return { library: JS_INTEROP, name: js, typeArgs: 0 };
  }
  const web = webMapping(identity);
  return web ? { library: PACKAGE_WEB, name: web, typeArgs: 0 } : undefined;
}

function host(type: IRType, identity: IRHostTypeIdentity, context: EmitContext): Emitted {
  const args = type.genericArgs ?? [];
  const arg = (index: number) => (args[index] ? emit(args[index], context).js : jsAny(context).js);
  if (identity.family === "typescript") {
    switch (identity.qualifiedName) {
      case "Array":
      case "ReadonlyArray":
        return nullable(same(`${jsType("JSArray", context)}<${arg(0)}>`), type.isNullable);
      case "Promise":
      case "PromiseLike":
        return nullable(same(`${jsType("JSPromise", context)}<${arg(0)}>`), type.isNullable);
      case "String":
        return nullable(primitive("String", "JSString", context), type.isNullable);
      case "Number":
        return nullable(primitive("num", "JSNumber", context), type.isNullable);
      case "Boolean":
        return nullable(primitive("bool", "JSBoolean", context), type.isNullable);
      case "Date":
        return nullable(same(dateSupport(context)), type.isNullable);
      // The runtime value is the argument itself; only optionality or readonly-ness is lost.
      case "Partial":
      case "Required":
      case "Readonly":
        if (args[0]) return nullable(emit(args[0], context), type.isNullable);
        break;
      case "NonNullable":
        if (args[0]) {
          const inner = emit(args[0], context);
          if (inner.text === "void" || inner.text === jsAny(context).text || (inner.admitsNull && !inner.text.endsWith("?"))) {
            return inner;
          }
          return nullable(
            { text: stripNullable(inner.text), js: stripNullable(inner.js), admitsNull: false },
            type.isNullable,
          );
        }
        break;
    }
    const js = JS_TYPES.get(identity.qualifiedName);
    if (js && identity.libraries.some((file) => ES_LIBRARY.test(file))) {
      return nullable(same(jsType(js, context)), type.isNullable);
    }
    const web = webMapping(identity);
    if (web) return nullable(same(context.plan.importName(PACKAGE_WEB, web)), type.isNullable);
  }
  const written = type.originalText ?? identity.qualifiedName;
  return fallback(
    context,
    "",
    written,
    `TypeScript host type ${codeSpan(written)} (${identity.libraries[0] ?? identity.family}) has no Dart mapping.`,
  );
}

/** A use of a name from the shared support library, if there is one. */
function sharedName(context: EmitContext, name: string): string | undefined {
  if (!context.shared) return undefined;
  context.shared.used.add(name);
  return context.plan.siblingName(context.shared.path, name);
}

/**
 * The `JSDate` extension type for the JavaScript `Date`: the shared support
 * library's in a multi-library run, otherwise one stated in this library.
 */
export function dateSupport(context: EmitContext): string {
  const shared = sharedName(context, "JSDate");
  if (shared) return shared;
  const any = jsType("JSObject", context);
  return context.plan.support({
    key: "host:Date",
    base: "JSDate",
    dynamicLike: false,
    render: (name) => renderJSDate(name, any),
  });
}

/**
 * The named, documented typedef for a type parameter of a construct signature
 * that no type parameter of the class stands for (a Dart constructor cannot be
 * generic).
 */
export function constructorTypeParameter(context: EmitContext, owner: string, ownerKey: string, parameter: string): string {
  const any = jsAny(context).text;
  return context.plan.support({
    key: `constructor-type-parameter:${ownerKey}.${parameter}`,
    base: supportBase("", `${owner} constructor ${parameter}`),
    dynamicLike: true,
    render: (name) => [
      ...commentLines(
        "///",
        `Type parameter ${codeSpan(parameter)} of a TypeScript construct signature of ${codeSpan(owner)}: a Dart constructor cannot declare type parameters, and the signature's return type does not tie it to one of the class's.`,
      ),
      `typedef ${name} = ${any};`,
    ],
  });
}

/**
 * A named `JSAny?` typedef stated once per library: unresolved references,
 * unmapped host types and unrepresentable syntax.
 */
function fallback(context: EmitContext, prefix: string, text: string, doc: string): Emitted {
  const any = jsAny(context).text;
  const token = context.plan.support({
    key: `fallback:${text}`,
    base: supportBase(prefix, text),
    dynamicLike: true,
    render: (name) => [...commentLines("///", doc), `typedef ${name} = ${any};`],
  });
  return same(token, true);
}

export { isSupportToken };
