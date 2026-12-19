import { IRParameter, IRTypeParam } from "@ir/signature";
import { IRHostTypeIdentity, IRType, TypeKind } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import { BROWSER_TYPES } from "./browserTypes";
import { LibraryPlan, isSupportToken, supportBase } from "./library";
import { IMPORT_CLOSE, IMPORT_OPEN, IMPORT_SEP, SUPPORT_CLOSE, SUPPORT_OPEN } from "./markers";
import { ProgramIndex, TypeTarget } from "./program";
import type { RoutePlan } from "./routes";
import { jsDateExtensionName, renderJSDate } from "./support";
import { typedefCycle } from "./typedefs";
import { blockComment, codeSpan, commentLines, dartString } from "./text";

/**
 * Everything type emission needs, passed explicitly. `scope` maps lexical
 * TypeScript type-parameter names to their Dart spellings.
 */
export interface EmitContext {
  plan: LibraryPlan;
  index: ProgramIndex;
  file: string;
  /** TypeScript type-parameter name → Dart text (a name or a substitution). */
  scope: ReadonlyMap<string, string>;
  /**
   * Member names in scope inside the class being emitted. A same-library type
   * with one of these names would resolve to the member, so it is qualified
   * through a self-import instead.
   */
  shadowed?: ReadonlySet<string>;
  /** This library's own output path, for self-qualified references. */
  outputPath?: string;
  /**
   * The shared support library for multi-library runs (`E-40`); `used`
   * collects the support names this library referenced.
   */
  shared?: { path: string; used: Set<string> };
  /** The `export as namespace` global this library's module is reached through. */
  jsRoot?: string;
  /** FQN of the declaration being emitted. */
  currentFQN?: string;
  /** Where export routes put each declaration at runtime (HD-17). */
  routes?: RoutePlan;
  /** Binds the declaration at exactly this path, as segments (a public name's second binding, HD-18). */
  segmentsOverride?: readonly string[];
}

/** A use of a name from the shared support library, if there is one. */
function sharedName(context: EmitContext, name: string): string | undefined {
  if (!context.shared) return undefined;
  context.shared.used.add(name);
  return context.plan.siblingName(context.shared.path, name);
}

/**
 * The Dart text of every type parameter of a generic declaration instantiated
 * with `args`, in the declaration's own environment.
 *
 * A written argument is emitted in the caller's context. A missing one takes the
 * parameter's default, and a default is written in the *declaration's*
 * environment: `U = T` in `Pair<T, U = T>` names the `T` of `Pair`, which by then
 * stands for the argument written for it. Emitting it in the caller's context
 * instead would read whatever `T` the caller happens to have, or none
 * (`Pair<string>` inside `f<T>` is `Pair<String, String>`, not `Pair<String, T>`).
 * The environment holds only the declaration's own earlier parameters: a default
 * can name nothing else that is lexical.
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
      ? emit(arg, argContext).text
      : parameter.default
        ? emit(parameter.default, { ...argContext, scope: new Map(scope) }).text
        : "dynamic";
    scope.set(parameter.name, text);
    return text;
  });
  return { texts, scope };
}

/** A context whose scope substitutes `typeParams` with emitted `args`. */
export function withSubstitution(
  context: EmitContext,
  typeParams: readonly IRTypeParam[] | undefined,
  args: readonly IRType[] | undefined,
  argContext: EmitContext,
): EmitContext {
  if (!typeParams || typeParams.length === 0) return context;
  const scope = new Map(context.scope);
  for (const [name, text] of instantiate(typeParams, args, argContext).scope) scope.set(name, text);
  return { ...context, scope };
}

interface Emitted {
  text: string;
  /** `dynamic`, `void`, `Null` and dynamic typedefs take no `?`. */
  admitsNull: boolean;
}

/** Extends a scope with a declaration's type parameters. */
export function withTypeParams(
  context: EmitContext,
  typeParams: readonly IRTypeParam[] | undefined,
): EmitContext {
  if (!typeParams || typeParams.length === 0) return context;
  const scope = new Map(context.scope);
  for (const parameter of typeParams) {
    scope.set(parameter.name, parameter.dartName ?? parameter.name);
  }
  return { ...context, scope };
}

/**
 * `<T extends Bound, U>`. TypeScript default type arguments have no Dart
 * spelling; they are applied at use sites instead (see `padTypeArguments`).
 * A bound that does not lower to a usable Dart type is kept as a comment.
 */
export function emitTypeParams(
  typeParams: readonly IRTypeParam[] | undefined,
  context: EmitContext,
): string {
  if (!typeParams || typeParams.length === 0) return "";
  const parts = typeParams.map((parameter) => {
    const name = parameter.dartName ?? parameter.name;
    if (!parameter.constraint) return name;
    const bound = emit(parameter.constraint, context);
    // Only class-like bounds are kept. Primitive and degraded bounds add
    // nothing an interop binding can enforce, and keeping them makes
    // otherwise-valid instantiations fail Dart's bound check.
    const classLike =
      !bound.admitsNull && parameter.constraint.reference?.resolvedFQN !== undefined;
    if (!classLike) {
      const original = parameter.constraint.originalText ?? bound.text;
      return `${name} ${blockComment(`extends ${original}`)}`;
    }
    return `${name} extends ${bound.text}`;
  });
  return `<${parts.join(", ")}>`;
}

export function emitType(type: IRType, context: EmitContext): string {
  return emit(type, context).text;
}

/** Whether an emitted type string already admits null. */
export function typeAdmitsNull(type: IRType, context: EmitContext): boolean {
  return emit(type, context).admitsNull;
}

/**
 * A dart:core type name, qualified through `dart:core` when a member of the
 * class being emitted shadows it (a JavaScript property named `bool`).
 */
export function core(name: string, context: EmitContext): string {
  return context.shadowed?.has(name) ? context.plan.importName("dart:core", name) : name;
}

function nullable(base: Emitted, isNullable: boolean): Emitted {
  if (!isNullable || base.admitsNull) return base;
  return { text: `${base.text}?`, admitsNull: true };
}

function plain(text: string): Emitted {
  return { text, admitsNull: false };
}

const DYNAMIC: Emitted = { text: "dynamic", admitsNull: true };

function emit(type: IRType, context: EmitContext): Emitted {
  switch (type.kind) {
    case TypeKind.Any:
    case TypeKind.Unknown:
      return DYNAMIC;
    case TypeKind.Never:
      return type.isNullable ? { text: "Null", admitsNull: true } : plain("Never");
    case TypeKind.Null:
    case TypeKind.Undefined:
      return { text: "Null", admitsNull: true };
    case TypeKind.Void:
      return { text: "void", admitsNull: true };
    case TypeKind.String:
    case TypeKind.StringLiteral:
      return nullable(plain(core("String", context)), type.isNullable);
    case TypeKind.Number:
    case TypeKind.NumberLiteral:
      return nullable(plain(core("num", context)), type.isNullable);
    case TypeKind.Boolean:
    case TypeKind.BooleanLiteral:
      return nullable(plain(core("bool", context)), type.isNullable);
    case TypeKind.BigInt:
      return nullable(bigIntSupport(context), type.isNullable);
    case TypeKind.Object:
      return nullable(plain(core("Object", context)), type.isNullable);
    case TypeKind.Array:
      return nullable(
        plain(`${core("List", context)}<${emit(type.elementType!, context).text}>`),
        type.isNullable,
      );
    case TypeKind.Tuple:
      return nullable(tuple(type, context), type.isNullable);
    case TypeKind.Function:
      return nullable(functionType(type, context), type.isNullable);
    case TypeKind.Union:
      return union(type, context);
    case TypeKind.Intersection:
      return intersection(type, context);
    case TypeKind.TypeReference:
      return reference(type, context);
    case TypeKind.Unsupported:
      if (type.aliasName) return { text: type.aliasName, admitsNull: true };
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
  const members = (type.tupleTypes ?? []).map((member) => emit(member, context));
  const unique = [...new Set(members.map((member) => member.text))];
  const list = core("List", context);
  if (unique.length === 1) return plain(`${list}<${unique[0]}>`);
  if (unique.length === 0) return plain(`${list}<dynamic>`);
  return plain(`${list}<${core("Object", context)}?>`);
}

/** `R Function(A, [B])`, generic when the TypeScript signature is. */
function functionType(type: IRType, context: EmitContext): Emitted {
  const inner = withTypeParams(context, type.typeParams);
  const returnType = type.returnType ? emit(type.returnType, inner).text : "void";
  const required: string[] = [];
  const optional: string[] = [];
  for (const parameter of type.parameters ?? []) {
    if (parameter.isRest) {
      const element = restElement(parameter, inner);
      for (let index = 0; index < REST_ARITY; index++) optional.push(element);
      continue;
    }
    const text = emit(parameter.type, inner).text;
    (parameter.isOptional ? optional : required).push(text);
  }
  let parameters = required.join(", ");
  if (optional.length > 0) {
    parameters += `${parameters ? ", " : ""}[${optional.join(", ")}]`;
  }
  const typeParams = emitTypeParams(type.typeParams, inner);
  return plain(`${returnType} Function${typeParams}(${parameters})`);
}

/**
 * How many optional positional parameters stand in for a rest parameter.
 * js_facade_gen §6.4 uses five; package:js omits unpassed optionals, so
 * JavaScript sees exactly the arguments given (`E-31`).
 */
export const REST_ARITY = 5;

export function restElement(parameter: IRParameter, context: EmitContext): string {
  const type = parameter.type;
  if (type.kind === TypeKind.Array && type.elementType) {
    return emit(type.elementType, context).text;
  }
  if (
    type.kind === TypeKind.TypeReference &&
    (type.name === "Array" || type.name === "ReadonlyArray") &&
    type.genericArgs?.length === 1
  ) {
    return emit(type.genericArgs[0], context).text;
  }
  return "dynamic";
}

function arrayElement(type: IRType): IRType | undefined {
  if (type.kind === TypeKind.Array) return type.elementType;
  if (
    type.kind === TypeKind.TypeReference &&
    (type.host?.qualifiedName === "Array" || type.host?.qualifiedName === "ReadonlyArray")
  ) {
    return type.genericArgs?.[0];
  }
  return undefined;
}

/** `List<lub>` when every member is an array, else undefined. */
function listUpperBound(members: readonly IRType[], context: EmitContext): string | undefined {
  if (members.length < 2) return undefined;
  const elements = members.map(arrayElement);
  if (elements.some((element) => !element)) return undefined;
  const list = core("List", context);
  const texts = [...new Set(elements.map((element) => emit(element!, context).text))];
  if (texts.length === 1) return `${list}<${texts[0]}>`;
  const inner = listUpperBound(elements as IRType[], context);
  return `${list}<${inner ?? "dynamic"}>`;
}

type UnionShape =
  | { kind: "single"; emitted: Emitted }
  | { kind: "degraded"; members: string[]; display: string };

function unionShape(type: IRType, context: EmitContext): UnionShape {
  const members = type.unionTypes ?? [];
  const hasVoid = members.some((member) => member.kind === TypeKind.Void);
  const concrete = members.filter((member) => member.kind !== TypeKind.Void);
  if (concrete.length === 0) return { kind: "single", emitted: { text: "void", admitsNull: true } };

  const emitted = concrete.map((member) => emit(member, context));
  const isNullable = type.isNullable || hasVoid || emitted.some((member) => member.admitsNull);
  const unique = [...new Set(emitted.map((member) => stripNullable(member.text)))];
  if (unique.length === 1) {
    const only = emitted.find((member) => stripNullable(member.text) === unique[0])!;
    if (only.admitsNull && !only.text.endsWith("?")) return { kind: "single", emitted: only };
    return { kind: "single", emitted: nullable(plain(unique[0]), isNullable) };
  }
  if (unique.includes("dynamic")) return { kind: "single", emitted: DYNAMIC };
  // A union of lists is a list of the members' least upper bound
  // (`number[][] | number[][][]` → `List<List<dynamic>>`), as js_facade_gen
  // computes; more precise than degrading the whole union.
  const listBound = listUpperBound(concrete, context);
  if (listBound) return { kind: "single", emitted: nullable(plain(listBound), isNullable) };
  // Members that are themselves support typedefs are described by their
  // TypeScript spelling; their Dart names are not allocated yet.
  const described = unique.map((text) => {
    if (!text.includes(SUPPORT_OPEN)) return plainText(text);
    const member = concrete.find((_, index) => stripNullable(emitted[index].text) === text);
    return member?.originalText ?? member?.name ?? plainText(text);
  });
  return { kind: "degraded", members: described, display: described.join(" | ") };
}

/**
 * When an author's alias is itself a degraded union, the alias is the named
 * degradation; returns the doc text for it instead of minting a second name.
 */
export function aliasUnionDisplay(type: IRType, context: EmitContext): string | undefined {
  if (type.kind !== TypeKind.Union) return undefined;
  const shape = unionShape(type, context);
  return shape.kind === "degraded" ? shape.display : undefined;
}

function union(type: IRType, context: EmitContext): Emitted {
  const shape = unionShape(type, context);
  if (shape.kind === "single") return shape.emitted;
  // A multi-member union is a named degradation, stated once (`E-18`,
  // design principle 2). It is deliberately not generic: the typedef is
  // `dynamic`, so arguments would carry no meaning.
  const token = context.plan.support({
    key: `union:${shape.display}`,
    base: unionBase(shape.members),
    dynamicLike: true,
    render: (name) => [
      ...commentLines("///", `A JavaScript union of ${codeSpan(shape.display)}; Dart has no union types.`),
      `typedef ${name} = dynamic;`,
    ],
  });
  return { text: token, admitsNull: true };
}

function unionBase(members: readonly string[]): string {
  const words = members.map((member) => supportBase("", member));
  const joined = words.join("Or");
  return joined.length > 60 ? `${words[0]}OrOther` : joined || "Union";
}

/** Emitted text with placeholder tokens reduced to bare names, for docs/keys. */
function plainText(text: string): string {
  return text
    .replace(new RegExp(`${IMPORT_OPEN}\\d+${IMPORT_SEP}([^${IMPORT_CLOSE}]+)${IMPORT_CLOSE}`, "g"), "$1")
    .replace(new RegExp(`${SUPPORT_OPEN}\\d+${SUPPORT_CLOSE}`, "g"), "…");
}

function stripNullable(text: string): string {
  return text.endsWith("?") ? text.slice(0, -1) : text;
}

/**
 * `A & B` is an `A`, so the first member is a real supertype and more useful
 * than any degradation (js_facade_gen §5.3). The discarded members stay on
 * record in a comment.
 */
function intersection(type: IRType, context: EmitContext): Emitted {
  const members = (type.intersectionTypes ?? []).map((member) => emit(member, context));
  const unique = [...new Set(members.map((member) => member.text))];
  const first = members[0] ?? DYNAMIC;
  const base = nullable(first, type.isNullable);
  if (unique.length <= 1) return base;
  const comment = [
    ...new Set(
      (type.intersectionTypes ?? []).map((member, index) =>
        members[index].text.includes(SUPPORT_OPEN)
          ? member.originalText ?? member.name
          : plainText(members[index].text),
      ),
    ),
  ].join("&");
  return { text: `${base.text} ${blockComment(comment)}`, admitsNull: base.admitsNull };
}

function reference(type: IRType, context: EmitContext): Emitted {
  // 1. Lexical type parameter.
  if (!type.reference && !type.host) {
    const scoped = context.scope.get(type.name);
    if (scoped) {
      // A substitution may already admit null (`dynamic`, `String?`, a
      // degradation typedef).
      const admits =
        scoped === "dynamic" || scoped.endsWith("?") || isSupportToken(scoped) || scoped === "void";
      return admits ? { text: scoped, admitsNull: true } : nullable(plain(scoped), type.isNullable);
    }
  }

  // 2. Linked project declaration.
  const target = type.reference?.resolvedFQN
    ? context.index.typeTarget(type.reference.resolvedFQN)
    : undefined;
  if (target?.kind === "enumValue") return nullable(plain(target.dartType), type.isNullable);
  if (target?.kind === "type") {
    const name =
      target.file !== context.file
        ? context.plan.siblingName(
            context.index.outputPathOfFile.get(target.file)!,
            target.dartName,
          )
        : context.shadowed?.has(target.dartName) && context.outputPath
          ? context.plan.siblingName(context.outputPath, target.dartName)
          : target.dartName;
    const args = padTypeArguments(type.genericArgs ?? [], target.typeParams, context);
    const lowering =
      target.facet.ir.kind === "typeAlias"
        ? aliasLowering(target, context, new Set([target.fqn]))
        : undefined;
    // A `dynamic` alias ignores its arguments, and instantiating one with a
    // generic function's own type parameter crashes the Dart 3.13 analyzer
    // (D-23). An alias that is only nullable (`type Maybe<T> = T | null`) is a
    // real type: it keeps its arguments and, already admitting null, takes no `?`.
    if (lowering?.dynamicLike) return { text: name, admitsNull: true };
    if (lowering?.admitsNull) return { text: `${name}${args}`, admitsNull: true };
    return nullable(plain(`${name}${args}`), type.isNullable);
  }

  // 3. Host environment type, matched by checker identity: also a platform
  // type the project only adds members to (HD-22), whose uses stay the SDK's.
  const hostIdentity =
    type.host ??
    (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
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

/** What a type alias's right-hand side lowers to, as far as its use sites care. */
interface AliasLowering {
  /** Already admits null (`dynamic`, `String?`, a degradation): a use site adds no `?`. */
  admitsNull: boolean;
  /**
   * Lowers to `dynamic` (or `void`, `Null`), alone or as a named degradation:
   * arguments mean nothing to it. Decided by what the alias is, never by whether
   * it admits null: `T | null` is representable and keeps its arguments.
   */
  dynamicLike: boolean;
}

const OPAQUE: AliasLowering = { admitsNull: true, dynamicLike: true };
const CLEAR: AliasLowering = { admitsNull: false, dynamicLike: false };

/**
 * The lowering of the alias `target` names. Decided on the IR so that asking
 * does not register imports or support declarations, and in the alias's own
 * environment: a bare name in its right-hand side is lexical when the alias
 * declares that type parameter, whatever scope the asking use site has.
 */
function aliasLowering(
  target: Extract<TypeTarget, { kind: "type" }>,
  context: EmitContext,
  seen: Set<string>,
): AliasLowering {
  // A typedef that refers back to itself is emitted as `dynamic` (Dart rejects the
  // cycle), whatever its right-hand side says: a recursive function alias too.
  if (typedefCycle(target.facet, context)) return OPAQUE;
  return irLowering(
    (target.facet.ir as IRTypeAlias).type,
    context,
    seen,
    new Set(target.typeParams.map((parameter) => parameter.name)),
  );
}

function irLowering(
  type: IRType,
  context: EmitContext,
  seen: Set<string>,
  lexical: ReadonlySet<string>,
): AliasLowering {
  const inner = irLoweringOf(type, context, seen, lexical);
  return { admitsNull: type.isNullable || inner.admitsNull, dynamicLike: inner.dynamicLike };
}

function irLoweringOf(
  type: IRType,
  context: EmitContext,
  seen: Set<string>,
  lexical: ReadonlySet<string>,
): AliasLowering {
  switch (type.kind) {
    case TypeKind.Any:
    case TypeKind.Unknown:
    case TypeKind.Void:
    case TypeKind.Null:
    case TypeKind.Undefined:
    case TypeKind.Unsupported:
      return OPAQUE;
    case TypeKind.Union: {
      const all = type.unionTypes ?? [];
      const members = all.filter((member) => member.kind !== TypeKind.Void);
      if (members.length === 0) return OPAQUE;
      const lowerings = members.map((member) => irLowering(member, context, seen, lexical));
      const admitsNull = all.length > members.length || lowerings.some((lowering) => lowering.admitsNull);
      const kinds = new Set(
        members.map(
          (member) => scalarKind(member) ?? JSON.stringify(member.reference?.resolvedFQN ?? member.originalText),
        ),
      );
      // A union of lists is their least upper bound, a real `List` (`unionShape`).
      if (kinds.size > 1 && members.every((member) => arrayElement(member))) return { admitsNull, dynamicLike: false };
      // Several distinct members are a named degradation; one is that member.
      if (kinds.size > 1) return OPAQUE;
      return { admitsNull, dynamicLike: lowerings[0].dynamicLike };
    }
    case TypeKind.TypeReference: {
      const fqn = type.reference?.resolvedFQN;
      if (!fqn) {
        if (type.host || lexical.has(type.name)) return CLEAR;
        // An unresolved reference lowers to a `dynamic` typedef.
        return OPAQUE;
      }
      const target = context.index.typeTarget(fqn);
      if (!target) return context.index.augmentedHost(fqn) === undefined ? OPAQUE : CLEAR;
      if (target.kind !== "type" || target.facet.ir.kind !== "typeAlias") return CLEAR;
      // A recursive alias is a `dynamic` typedef.
      if (seen.has(fqn)) return OPAQUE;
      seen.add(fqn);
      return aliasLowering(target, context, seen);
    }
    default:
      return CLEAR;
  }
}

function scalarKind(type: IRType): string | undefined {
  switch (type.kind) {
    case TypeKind.String:
    case TypeKind.StringLiteral:
      return "String";
    case TypeKind.Number:
    case TypeKind.NumberLiteral:
      return "num";
    case TypeKind.Boolean:
    case TypeKind.BooleanLiteral:
      return "bool";
    default:
      return undefined;
  }
}

/**
 * Applies TypeScript default type arguments, which Dart cannot declare, at
 * the use site (`E-03` policy): a reference written with fewer arguments has
 * its missing trailing arguments filled from the target's defaults, written in
 * the target's environment (`instantiate`), or `dynamic` when it has none;
 * surplus arguments are dropped. A reference written with none stays raw, so
 * Dart instantiates it to bounds rather than pinning a default that may
 * violate another declaration's bound.
 */
function padTypeArguments(
  args: readonly IRType[],
  typeParams: readonly IRTypeParam[],
  context: EmitContext,
): string {
  if (typeParams.length === 0 || args.length === 0) return "";
  return `<${instantiate(typeParams, args, context).texts.join(", ")}>`;
}

/** A type that lowers to a Dart `List`, with the context its element is emitted in. */
export interface ListElement {
  element: IRType;
  context: EmitContext;
}

const ANY: IRType = { kind: TypeKind.Any, name: "any", isNullable: false };

/**
 * The element type of `type` when it lowers to a Dart `List` (`T[]`,
 * `Array<T>`, `ReadonlyArray<T>`, a tuple of one type, a type alias for one of
 * these, either with `| null`/`| undefined`), undefined for anything else. Read
 * from the IR rather than the emitted text, so an alias and a project
 * augmentation of `Array` are seen through.
 *
 * Why it exists: a JavaScript array reaches Dart as a `List<dynamic>`, and
 * dart2js rejects `getProperty<List<String>>` on it at run time. Code that
 * reads through `js_util` (the extensions of HD-22 and HD-23) has to know where
 * a list is to convert it.
 */
export function listElementOf(
  type: IRType,
  context: EmitContext,
  seen: ReadonlySet<string> = new Set(),
): ListElement | undefined {
  switch (type.kind) {
    case TypeKind.Array:
      return type.elementType ? { element: type.elementType, context } : undefined;
    case TypeKind.Tuple: {
      const members = type.tupleTypes ?? [];
      const unique = new Set(members.map((member) => emit(member, context).text));
      return unique.size === 1 ? { element: members[0], context } : undefined;
    }
    case TypeKind.Union: {
      const rest = (type.unionTypes ?? []).filter(
        (member) =>
          member.kind !== TypeKind.Void &&
          member.kind !== TypeKind.Null &&
          member.kind !== TypeKind.Undefined,
      );
      return rest.length === 1 ? listElementOf(rest[0], context, seen) : undefined;
    }
    case TypeKind.Intersection: {
      const first = type.intersectionTypes?.[0];
      return first ? listElementOf(first, context, seen) : undefined;
    }
    case TypeKind.TypeReference: {
      const fqn = type.reference?.resolvedFQN;
      const target = fqn ? context.index.typeTarget(fqn) : undefined;
      if (target) {
        if (target.kind !== "type" || target.facet.ir.kind !== "typeAlias" || seen.has(target.fqn)) {
          return undefined;
        }
        const alias = target.facet.ir as IRTypeAlias;
        return listElementOf(
          alias.type,
          withSubstitution(context, target.typeParams, type.genericArgs, context),
          new Set([...seen, target.fqn]),
        );
      }
      const identity = type.host ?? (fqn ? context.index.augmentedHost(fqn) : undefined);
      if (
        identity?.family === "typescript" &&
        (identity.qualifiedName === "Array" || identity.qualifiedName === "ReadonlyArray")
      ) {
        return { element: type.genericArgs?.[0] ?? ANY, context };
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/** `typedef` used for `bigint`, which has no faithful package:js type. */
function bigIntSupport(context: EmitContext): Emitted {
  const shared = sharedName(context, "JSBigInt");
  if (shared) return plain(shared);
  const token = context.plan.support({
    key: "host:bigint",
    base: "JSBigInt",
    dynamicLike: false,
    render: (name) => [
      "/// A JavaScript `bigint`. Dart's `BigInt` is a different runtime type.",
      `typedef ${name} = Object;`,
    ],
  });
  return plain(token);
}

const DOM_LIBRARY = /^lib\.(dom|webworker)/;
const ES_LIBRARY = /^lib\.(es|dom)/;

interface CoreType {
  /** The dart:core name. */
  name: string;
  /** How many leading TypeScript type parameters are the Dart type's own type arguments. */
  typeArgs: number;
}

/**
 * The TypeScript lib types the core lowering maps to a Dart core type. Both
 * the lowering of a reference (`host`) and the question of whether an
 * augmentation extends an SDK type (`sdkMapping`) read this one table. Not in
 * it: `Promise`/`PromiseLike` and `Date` (generated per-program classes, not
 * SDK types: `promiseSupport`, `dateSupport`) and
 * `Partial`/`Required`/`Readonly`/`NonNullable` (lib type aliases, which an
 * interface cannot augment).
 */
const CORE_TYPES: ReadonlyMap<string, CoreType> = new Map([
  ["Array", { name: "List", typeArgs: 1 }],
  ["ReadonlyArray", { name: "List", typeArgs: 1 }],
  ["Boolean", { name: "bool", typeArgs: 0 }],
  ["Number", { name: "num", typeArgs: 0 }],
  ["String", { name: "String", typeArgs: 0 }],
  ["Object", { name: "Object", typeArgs: 0 }],
  ["Function", { name: "Function", typeArgs: 0 }],
]);

/**
 * The library name of a type the backend generates instead of taking from the
 * Dart SDK. A JavaScript `Date` is a generated `JSDate` (HD-24): a Dart
 * `DateTime` is not the JavaScript object, so it can neither carry a `Date`
 * across the interop boundary nor have `js_util` reach its members.
 */
export const GENERATED_LIBRARY = "dart_bindgen:generated";

/** The Dart type a host (lib) type is lowered to, from the tables (HD-23, HD-24). */
export interface SdkMapping {
  library: string;
  name: string;
  /** See `CoreType.typeArgs`; platform classes are never generic in Dart. */
  typeArgs: number;
}

/** Whether a host identity maps to a Dart SDK platform class. */
export function isPlatformType(identity: IRHostTypeIdentity): boolean {
  return platformMapping(identity) !== undefined;
}

/**
 * The one lookup that decides whether a lib type has a Dart SDK type: the core
 * table (`Array` → `List`, `String`, …) or the platform registry
 * (`browserTypes.ts`).
 */
export function sdkMapping(identity: IRHostTypeIdentity): SdkMapping | undefined {
  if (identity.family !== "typescript") return undefined;
  if (identity.qualifiedName === "Date") return { library: GENERATED_LIBRARY, name: "JSDate", typeArgs: 0 };
  const coreType = CORE_TYPES.get(identity.qualifiedName);
  if (coreType) return { library: "dart:core", ...coreType };
  const platform = platformMapping(identity);
  return platform ? { ...platform, typeArgs: 0 } : undefined;
}

export function platformMapping(
  identity: IRHostTypeIdentity,
): { library: string; name: string } | undefined {
  if (identity.family !== "typescript") return undefined;
  for (const [library, names] of Object.entries(BROWSER_TYPES)) {
    const dartName = names[identity.qualifiedName];
    if (!dartName) continue;
    const pattern =
      library === "dart:typed_data" || library === "dart:math" ? ES_LIBRARY : DOM_LIBRARY;
    if (identity.libraries.some((file) => pattern.test(file))) {
      return { library, name: dartName };
    }
  }
  return undefined;
}

function host(type: IRType, identity: IRHostTypeIdentity, context: EmitContext): Emitted {
  const args = type.genericArgs ?? [];
  const arg = (index: number) => (args[index] ? emit(args[index], context).text : "dynamic");
  if (identity.family === "typescript") {
    const coreType = CORE_TYPES.get(identity.qualifiedName);
    if (coreType) {
      const typeArguments = Array.from({ length: coreType.typeArgs }, (_, index) => arg(index));
      const written = typeArguments.length > 0 ? `<${typeArguments.join(", ")}>` : "";
      return nullable(plain(`${core(coreType.name, context)}${written}`), type.isNullable);
    }
    switch (identity.qualifiedName) {
      case "Date":
        return nullable(plain(dateSupport(context)), type.isNullable);
      case "Promise":
      case "PromiseLike":
        return nullable(plain(`${promiseSupport(context)}<${arg(0)}>`), type.isNullable);
      // Verified utility lowerings (`E-36`, S5.18): the runtime value is the
      // argument itself; only optionality/readonly-ness is lost.
      case "Partial":
      case "Required":
      case "Readonly":
        if (args[0]) return nullable(emit(args[0], context), type.isNullable);
        break;
      case "NonNullable":
        if (args[0]) {
          const inner = emit(args[0], context);
          if (inner.text === "void" || inner.text === "dynamic" || (inner.admitsNull && !inner.text.endsWith("?"))) {
            return inner;
          }
          return nullable(plain(stripNullable(inner.text)), type.isNullable);
        }
        break;
    }
    const mapped = platformMapping(identity);
    if (mapped) {
      return nullable(
        plain(context.plan.importName(mapped.library, mapped.name)),
        type.isNullable,
      );
    }
  }
  const written = type.originalText ?? identity.qualifiedName;
  return fallback(
    context,
    "",
    written,
    `TypeScript host type ${codeSpan(written)} (${identity.libraries[0] ?? identity.family}) has no Dart mapping.`,
  );
}

/**
 * The `JSDate` interop class for the JavaScript `Date` (HD-24): the shared
 * support library's in a multi-library run, otherwise one stated in this
 * library under a name nothing in it takes. Every lowering of the lib `Date`
 * (a plain, nullable, list, union, generic or alias use, and the receiver of
 * its augmentation) comes through here.
 */
export function dateSupport(context: EmitContext): string {
  const shared = sharedName(context, "JSDate");
  if (shared) return shared;
  return context.plan.support({
    key: "host:Date",
    base: "JSDate",
    dynamicLike: false,
    companions: (name) => [jsDateExtensionName(name)],
    render: (name) => renderJSDate(name, jsDateExtensionName(name)),
  });
}

/** The per-library `Promise<T>` interop class (js_facade_gen §2.16). */
function promiseSupport(context: EmitContext): string {
  const shared = sharedName(context, "Promise");
  if (shared) return shared;
  const promiseToFuture = context.plan.importName(
    "package:js/js_util.dart",
    "promiseToFuture",
  );
  return context.plan.support({
    key: "host:Promise",
    base: "Promise",
    dynamicLike: false,
    render: (name) => [
      "/// A JavaScript `Promise`. Use `toFuture()` to await it from Dart.",
      `@JS(${dartString("Promise")})`,
      `abstract class ${name}<T> {}`,
      "",
      `extension ${name}ToFuture<T> on ${name}<T> {`,
      `  Future<T> toFuture() => ${promiseToFuture}<T>(this);`,
      "}",
    ],
  });
}

/**
 * The named, documented `dynamic` typedef for a type parameter of a construct
 * signature that no type parameter of the class stands for (HD-25). Dart
 * constructors cannot be generic. The unresolved-reference fallback would call it
 * a missing type, which it is not: it is a lexical parameter of the signature.
 */
export function constructorTypeParameter(
  context: EmitContext,
  owner: string,
  ownerKey: string,
  parameter: string,
): string {
  return context.plan.support({
    key: `constructor-type-parameter:${ownerKey}.${parameter}`,
    base: supportBase("", `${owner} constructor ${parameter}`),
    dynamicLike: true,
    render: (name) => [
      ...commentLines(
        "///",
        `Type parameter ${codeSpan(parameter)} of a TypeScript construct signature of ${codeSpan(owner)}: a Dart constructor cannot declare type parameters, and the signature's return type does not tie it to one of the class's.`,
      ),
      `typedef ${name} = dynamic;`,
    ],
  });
}

/**
 * A named `dynamic` typedef stated once per library (design principle 2):
 * unresolved references, unmapped host types and unrepresentable syntax.
 */
function fallback(
  context: EmitContext,
  prefix: string,
  text: string,
  doc: string,
): Emitted {
  const token = context.plan.support({
    key: `fallback:${text}`,
    base: supportBase(prefix, text),
    dynamicLike: true,
    render: (name) => [...commentLines("///", doc), `typedef ${name} = dynamic;`],
  });
  return { text: token, admitsNull: true };
}

export { isSupportToken };
