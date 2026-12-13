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
import { forEachIRTypeIn } from "@ir/visit";
import {
  dartName,
  EmitDiagnostic,
  EmittedDeclaration,
  jsName,
  jsSegments,
  signatureParameterNames,
} from "../packagejs/declarations";
import { enumValueType } from "../packagejs/program";
import { withoutImportTokens } from "../packagejs/library";
import { codeSpan, commentLines, dartDocLines, dartString } from "../packagejs/text";
import { isCallableOnly, typedefCycle } from "../packagejs/typedefs";
import {
  aliasUnionDisplay,
  constructorTypeParameter,
  core,
  dateSupport,
  Emitted,
  emitted,
  emitJsType,
  emitType,
  emitTypeParams,
  GENERATED_LIBRARY,
  JS_INTEROP,
  jsAny,
  JsEmitContext,
  jsMapping,
  jsType,
  PACKAGE_WEB,
  REST_ARITY,
  restElement,
  typeAdmitsNull,
  withSubstitution,
  withTypeParams,
} from "./types";

/**
 * Declarations for the `dart:js_interop` backend: every class and interface is
 * an extension type over `JSObject`, the form the Dart documentation
 * recommends for JavaScript interop
 * (https://dart.dev/interop/js-interop/usage). Members are `external`, renamed
 * with `@JS('key')` where the Dart name differs from the JavaScript one.
 *
 * Rules this file relies on, each checked under dart2js (which checks interop
 * signatures; `dart analyze` does not):
 * - An extension type member does not override a supertype's: it redeclares
 *   it, with any signature. Two supertypes that both have a member of one name
 *   are a conflict, unless the extension type declares that name itself.
 * - A static member conflicts with an inherited instance member of the same
 *   name; one of a pair is then a top-level binding.
 * - No member may be named like a member of `Object` (`toString`, `hashCode`,
 *   `noSuchMethod`, `runtimeType`): such a JavaScript member binds as `JS$name`
 *   (matching HD-28).
 * - A getter's type must be a subtype of its setter's.
 * - `@JS('key')` on a member and `@JS('a.b')` on a top-level path are used only
 *   when every segment is a plain JS identifier (REL-001, `dart2wasm` safety);
 *   every other key or path binds through `dart:js_interop_unsafe`.
 * - Named parameters exist only on object-literal factories.
 */

const OBJECT_MEMBERS: ReadonlySet<string> = new Set(["hashCode", "noSuchMethod", "runtimeType", "toString"]);

// ---------------------------------------------------------------------------
// Names and paths

function isComputed(binding: IRBindingName): boolean {
  return binding.name.startsWith("[") && binding.name.endsWith("]");
}

const JS_IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Whether `@JS` can spell one segment safely on both `dart2js` and `dart2wasm`
 * (REL-001): `dart2wasm` interpolates non-identifier `@JS` keys into single-quoted
 * JS bracket expressions without escaping `'`, `\`, or line terminators, so only
 * plain JS identifiers use `@JS`; every other key binds through
 * `dart:js_interop_unsafe` where `dartString(..., "'").toJS` escapes safely.
 */
export function isInteropKey(key: string): boolean {
  return JS_IDENTIFIER.test(key);
}

/** Whether `@JS` can spell a path: every segment is a plain JS identifier. */
export function isInteropPath(segments: readonly string[]): boolean {
  return segments.length > 0 && segments.every(isInteropKey);
}

function jsAnnotation(path: string, indent = ""): string {
  return `${indent}@JS(${dartString(path)})`;
}

function docs(node: { jsDoc?: string }, indent = ""): string[] {
  if (!node.jsDoc) return [];
  // Dart's analyzer warns on TypeScript's `{@inheritDoc}` tag as an unknown doc directive.
  const cleaned = node.jsDoc.replace(/\{@inheritDoc\b[^}]*\}/g, "").trim();
  return cleaned ? dartDocLines(cleaned, indent) : [];
}

// ---------------------------------------------------------------------------
// Parameters

/** Positional parameters, a rest parameter as `REST_ARITY` optional ones. */
export function formatParameters(parameters: readonly IRParameter[], context: JsEmitContext): string {
  return formatEntries(parameters.map((parameter) => ({ parameter, context })));
}

function formatEntries(entries: readonly { parameter: IRParameter; context: JsEmitContext }[]): string {
  const required: string[] = [];
  const optional: string[] = [];
  const names = signatureParameterNames(entries.map((entry) => entry.parameter));
  entries.forEach(({ parameter, context }, position) => {
    if (parameter.isRest) {
      const element = nullableText(restElement(parameter, context));
      for (const name of names[position]) optional.push(`${element} ${name}`);
      return;
    }
    const isOptional = parameter.isOptional || optional.length > 0;
    const type = isOptional ? nullableEmitted(emitted(parameter.type, context)) : emitType(parameter.type, context);
    (isOptional ? optional : required).push(`${type} ${names[position][0]}`);
  });
  const parts: string[] = [];
  if (required.length > 0) parts.push(required.join(", "));
  if (optional.length > 0) parts.push(`[${optional.join(", ")}]`);
  return parts.join(", ");
}

function nullableEmitted(type: Emitted): string {
  return type.admitsNull ? type.text : nullableText(type.text);
}

function nullableText(text: string): string {
  if (text === "void") return text;
  return text.endsWith("?") ? text : `${text}?`;
}

// ---------------------------------------------------------------------------
// Bindings through dart:js_interop_unsafe

function bareTypeName(text: string): string {
  return withoutImportTokens(text)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim()
    .replace(/\?$/, "")
    .replace(/^\w+\./, "");
}

/**
 * How a JavaScript value of type `type` reads back into its Dart spelling after
 * `getProperty<js>`: `.toDart` for strings and booleans, `.toDartDouble` for
 * numbers, nothing for a JavaScript type.
 */
function fromJs(expression: string, type: Emitted): string {
  if (!isDartPrimitive(type)) return expression;
  const optional = type.admitsNull ? "?" : "";
  const getter = bareTypeName(type.js) === "JSNumber" ? "toDartDouble" : "toDart";
  return `${expression}${optional}.${getter}`;
}

/** How a Dart value of type `type` becomes the JavaScript value it stands for. */
function toJs(expression: string, type: Emitted): string {
  if (!isDartPrimitive(type)) return expression;
  return `${expression}${type.admitsNull ? "?" : ""}.toJS`;
}

/**
 * Whether a type's Dart spelling is a Dart primitive (`num`, `String`, `bool`,
 * or a typedef of one) that converts to and from its JavaScript type. Any
 * other spelling already is a JavaScript type, under a typedef's name or with
 * the TypeScript type in a comment (`Event /* Event&T *\/`).
 */
function isDartPrimitive(type: Emitted): boolean {
  const js = bareTypeName(type.js);
  return ["JSString", "JSNumber", "JSBoolean"].includes(js) && bareTypeName(type.text) !== js;
}

interface UnsafeSite {
  /** The receiver expression (`this`, or a top-level getter for an object). */
  receiver: string;
  context: JsEmitContext;
}

function keyExpression(key: string): string {
  return `${dartString(key, "'")}.toJS`;
}

function useUnsafe(context: JsEmitContext): void {
  context.needs.unsafe = true;
}

/** `JSObject get _name => globalContext[...]...;`: the object at a path no `@JS` string can spell. */
function objectAt(topLevel: string[], name: string, segments: readonly string[], context: JsEmitContext): string {
  useUnsafe(context);
  context.plan.declare(name);
  const jsObject = jsType("JSObject", context);
  let expression = context.plan.importName(JS_INTEROP, "globalContext");
  for (const segment of segments) expression = `${expression}.getProperty<${jsObject}>(${keyExpression(segment)})`;
  topLevel.push(`${jsObject} get ${name} => ${expression};`);
  return name;
}

function unsafeReceiver(site: UnsafeSite): string {
  return site.receiver === "this" ? `(this as ${jsType("JSObject", site.context)})` : site.receiver;
}

function unsafeGetter(site: UnsafeSite, prefix: string, name: string, key: string, type: Emitted): string {
  useUnsafe(site.context);
  const read = `${unsafeReceiver(site)}.getProperty<${type.js}>(${keyExpression(key)})`;
  return `${prefix}${type.text} get ${name} => ${fromJs(read, type)};`;
}

function unsafeSetter(site: UnsafeSite, prefix: string, name: string, key: string, type: Emitted): string {
  useUnsafe(site.context);
  return `${prefix}set ${name}(${type.text} value) => ${unsafeReceiver(site)}.setProperty(${keyExpression(key)}, ${toJs("value", type)});`;
}

function unsafeMethod(
  site: UnsafeSite,
  indent: string,
  prefix: string,
  name: string,
  key: string,
  callable: { typeParams: readonly IRTypeParam[]; parameters: readonly IRParameter[]; returnType: IRType },
): string[] {
  useUnsafe(site.context);
  const context = withTypeParams(site.context, callable.typeParams);
  const returned = emitted(callable.returnType, context);
  const { text, args, required } = unsafeArguments(callable.parameters, context);
  const call = (list: string) =>
    returned.text === "void"
      ? `${unsafeReceiver(site)}.callMethodVarArgs(${keyExpression(key)}, ${list})`
      : fromJs(`${unsafeReceiver(site)}.callMethodVarArgs<${returned.js}>(${keyExpression(key)}, ${list})`, returned);
  const head = `${indent}${prefix}${returned.text} ${name}${emitTypeParams(callable.typeParams, context)}(${text})`;
  return argumentBody(head, indent, args, required, call, site.context, returned.text === "void");
}

/** A body that passes `args` to `call`, dropping trailing omitted optionals as JavaScript expects. */
function argumentBody(
  head: string,
  indent: string,
  args: readonly string[],
  required: number,
  call: (list: string) => string,
  context: JsEmitContext,
  isVoid = false,
): string[] {
  const any = jsAny(context).text;
  if (required === args.length) return [`${head} => ${call(`<${any}>[${args.join(", ")}]`)};`];
  let list = "args";
  while (args.some((arg) => arg.startsWith(`${list}`))) list = `${list}_`;
  return [
    `${head} {`,
    `${indent}  final ${list} = <${any}>[${args.join(", ")}];`,
    `${indent}  while (${list}.length > ${required} && ${list}.last == null) {`,
    `${indent}    ${list}.removeLast();`,
    `${indent}  }`,
    `${indent}  ${isVoid ? "" : "return "}${call(list)};`,
    `${indent}}`,
  ];
}

function unsafeArguments(
  parameters: readonly IRParameter[],
  context: JsEmitContext,
): { text: string; args: string[]; required: number } {
  const names = signatureParameterNames(parameters);
  const args: string[] = [];
  let required = 0;
  let optionalSeen = false;
  parameters.forEach((parameter, position) => {
    if (parameter.isRest) {
      optionalSeen = true;
      const element = emitted(restOfParameter(parameter), context);
      for (const name of names[position]) args.push(toJs(name, { ...element, admitsNull: true }));
      return;
    }
    if (parameter.isOptional) optionalSeen = true;
    const type = emitted(parameter.type, context);
    args.push(toJs(names[position][0], optionalSeen ? { ...type, admitsNull: true } : type));
    if (!optionalSeen) required++;
  });
  return { text: formatParameters(parameters, context), args, required };
}

function restOfParameter(parameter: IRParameter): IRType {
  const type = parameter.type;
  if (type.kind === TypeKind.Array && type.elementType) return type.elementType;
  if (type.kind === TypeKind.TypeReference && (type.name === "Array" || type.name === "ReadonlyArray")) {
    return type.genericArgs?.[0] ?? ANY;
  }
  return ANY;
}

const ANY: IRType = { kind: TypeKind.Any, name: "any", isNullable: false };

// ---------------------------------------------------------------------------
// Members

type MemberKind = "property" | "method" | "getter" | "setter" | "index";

/** A member as declared on some class or interface, in the environment of the type that reaches it. */
interface Member {
  kind: MemberKind;
  member: IRProperties | IRMethod | IRGetAccessor | IRSetAccessor | IRIndexSignatures[];
  context: JsEmitContext;
  /** For a getter, the setter of the same name its declaration has. */
  setter?: IRSetAccessor;
}

interface Sink {
  body: string[];
  topLevel: string[];
}

interface Owner {
  dartName: string;
  segments: readonly string[];
  /** Whether `@JS` can spell the owner's path; otherwise constructors and statics read it through an object. */
  expressible: boolean;
  context: JsEmitContext;
  /** Statics see no type parameters of the class (TypeScript forbids it). */
  staticContext: JsEmitContext;
  /** Dart names a static member must not take: every instance member, own or inherited. */
  instanceNames: ReadonlySet<string>;
  /** Dart member names already used in the body, to keep renamed members apart. */
  used: Set<string>;
  sink: Sink;
  objectName?: string;
  /**
   * Keys of instance members the type declares a getter for and no setter,
   * whose inherited setters would conflict with each other or not take the
   * getter's type: the type declares the setter too, with the getter's type.
   */
  partnerSetters?: ReadonlySet<string>;
}

function ownerObject(owner: Owner): string {
  if (!owner.objectName) {
    owner.objectName = objectAt(owner.sink.topLevel, `_${owner.dartName}$object`, owner.segments, owner.context);
  }
  return owner.objectName;
}

/** The Dart name a member is written with: its own, or `JS$name` when every Dart object has it (HD-28). */
function memberName(member: IRBindingName, owner: Owner, isStatic: boolean): string {
  const raw = dartName(member);
  if (!OBJECT_MEMBERS.has(raw)) return raw;
  let name = `JS$${raw}`;
  while (owner.used.has(name) || owner.used.has(`static:${name}`) || owner.instanceNames.has(name)) name = `${name}_`;
  void isStatic;
  return name;
}

function annotationFor(name: string, key: string, indent: string): string[] {
  return name === key ? [] : [jsAnnotation(key, indent)];
}

/** A static that would collide with an instance member is a top-level `Owner_name`. */
function staticBinding(member: IRBindingName, owner: Owner, name: string): { topLevel: boolean; name: string } {
  if (!owner.instanceNames.has(name) && !owner.used.has(name)) return { topLevel: false, name };
  const binding = `${owner.dartName}_${dartName(member)}`;
  owner.context.plan.declarePublic(binding);
  return { topLevel: true, name: binding };
}

interface Accessor {
  name: string;
  key: string;
  type: Emitted;
  docs: string[];
}

function emitGetterLike(accessor: Accessor, isStatic: boolean, owner: Owner, setterType?: Emitted): void {
  const { sink } = owner;
  if (isStatic) {
    const binding = staticBinding({ name: accessor.name }, owner, accessor.name);
    if (!owner.expressible || !isInteropKey(accessor.key)) {
      const site = { receiver: ownerObject(owner), context: owner.context };
      const target = binding.topLevel ? sink.topLevel : sink.body;
      const prefix = binding.topLevel ? "" : "  static ";
      target.push(...accessor.docs.map((line) => (binding.topLevel ? line.trimStart() : line)));
      target.push(unsafeGetter(site, prefix, binding.name, accessor.key, accessor.type));
      if (setterType) target.push(unsafeSetter(site, prefix, binding.name, accessor.key, setterType));
      return;
    }
    if (binding.topLevel) {
      const path = [...owner.segments, accessor.key].join(".");
      sink.topLevel.push(
        ...accessor.docs.map((line) => line.trimStart()),
        jsAnnotation(path),
        `external ${accessor.type.text} get ${binding.name};`,
      );
      if (setterType) sink.topLevel.push(jsAnnotation(path), `external set ${binding.name}(${setterType.text} value);`);
      return;
    }
    sink.body.push(
      ...accessor.docs,
      ...annotationFor(binding.name, accessor.key, "  "),
      `  external static ${accessor.type.text} get ${binding.name};`,
    );
    if (setterType) {
      sink.body.push(
        ...annotationFor(binding.name, accessor.key, "  "),
        `  external static set ${binding.name}(${setterType.text} value);`,
      );
    }
    return;
  }
  if (!isInteropKey(accessor.key)) {
    const site = { receiver: "this", context: owner.context };
    sink.body.push(...accessor.docs, unsafeGetter(site, "  ", accessor.name, accessor.key, accessor.type));
    if (setterType) sink.body.push(unsafeSetter(site, "  ", accessor.name, accessor.key, setterType));
    return;
  }
  sink.body.push(
    ...accessor.docs,
    ...annotationFor(accessor.name, accessor.key, "  "),
    `  external ${accessor.type.text} get ${accessor.name};`,
  );
  if (setterType) {
    sink.body.push(
      ...annotationFor(accessor.name, accessor.key, "  "),
      `  external set ${accessor.name}(${setterType.text} value);`,
    );
  }
}

function emitSetterOnly(name: string, key: string, type: Emitted, isStatic: boolean, owner: Owner): void {
  const { sink } = owner;
  if (isStatic) {
    const binding = staticBinding({ name }, owner, name);
    if (!owner.expressible || !isInteropKey(key)) {
      const site = { receiver: ownerObject(owner), context: owner.context };
      (binding.topLevel ? sink.topLevel : sink.body).push(
        unsafeSetter(site, binding.topLevel ? "" : "  static ", binding.name, key, type),
      );
      return;
    }
    if (binding.topLevel) {
      sink.topLevel.push(jsAnnotation([...owner.segments, key].join(".")), `external set ${binding.name}(${type.text} value);`);
      return;
    }
    sink.body.push(...annotationFor(binding.name, key, "  "), `  external static set ${binding.name}(${type.text} value);`);
    return;
  }
  if (!isInteropKey(key)) {
    sink.body.push(unsafeSetter({ receiver: "this", context: owner.context }, "  ", name, key, type));
    return;
  }
  sink.body.push(...annotationFor(name, key, "  "), `  external set ${name}(${type.text} value);`);
}

function propertyEmitted(property: IRProperties, context: JsEmitContext): Emitted {
  const type = emitted(property.type, context);
  if (!property.isOptional || type.admitsNull) return type;
  return { text: nullableText(type.text), js: nullableText(type.js), admitsNull: true };
}

function emitProperty(property: IRProperties, owner: Owner, context: JsEmitContext): void {
  if (isComputed(property)) {
    owner.sink.body.push(...commentLines("//", `Unsupported computed JavaScript member preserved in IR: ${property.name}`, "  "));
    return;
  }
  const name = memberName(property, owner, property.isStatic);
  owner.used.add(`${property.isStatic ? "static:" : ""}${name}`);
  const type = propertyEmitted(property, context);
  const partner = property.isReadonly && !property.isStatic && owner.partnerSetters?.has(jsName(property));
  if (partner) owner.sink.body.push(...partnerSetterComment(jsName(property)));
  emitGetterLike(
    { name, key: jsName(property), type, docs: docs(property, "  ") },
    property.isStatic,
    owner,
    property.isReadonly && !partner ? undefined : type,
  );
}

function partnerSetterComment(key: string): string[] {
  return commentLines("//", `${key}: read-only here, but its supertypes have setters; declared with this getter's type`, "  ");
}

function emitMethod(method: IRMethod, owner: Owner, context: JsEmitContext): void {
  if (isComputed(method)) {
    owner.sink.body.push(...commentLines("//", `Unsupported computed JavaScript member preserved in IR: ${method.name}`, "  "));
    return;
  }
  const key = jsName(method);
  const name = memberName(method, owner, method.isStatic);
  owner.used.add(`${method.isStatic ? "static:" : ""}${name}`);
  const inner = withTypeParams(context, method.typeParams);
  const returned = emitType(method.returnType, inner);
  const signature = (binding: string) =>
    `${returned} ${binding}${emitTypeParams(method.typeParams, inner)}(${formatParameters(method.parameters, inner)})`;
  const { sink } = owner;
  if (method.isStatic) {
    const binding = staticBinding(method, owner, name);
    if (!owner.expressible || !isInteropKey(key)) {
      const site = { receiver: ownerObject(owner), context };
      const indent = binding.topLevel ? "" : "  ";
      (binding.topLevel ? sink.topLevel : sink.body).push(
        ...docs(method, indent),
        ...unsafeMethod(site, indent, binding.topLevel ? "" : "static ", binding.name, key, { ...method, returnType: method.returnType }),
      );
      return;
    }
    if (binding.topLevel) {
      sink.topLevel.push(...docs(method), jsAnnotation([...owner.segments, key].join(".")), `external ${signature(binding.name)};`);
      return;
    }
    sink.body.push(...docs(method, "  "), ...annotationFor(binding.name, key, "  "), `  external static ${signature(binding.name)};`);
    return;
  }
  if (!isInteropKey(key)) {
    sink.body.push(...docs(method, "  "), ...unsafeMethod({ receiver: "this", context }, "  ", "", name, key, method));
    return;
  }
  sink.body.push(...docs(method, "  "), ...annotationFor(name, key, "  "), `  external ${signature(name)};`);
}

/**
 * Getters and setters by JavaScript name, paired so a setter takes a type its
 * getter's is a subtype of (an extension type requires it). TypeScript lets an
 * accessor pair differ (`get x(): string; set x(v: string | number)`); the
 * setter then takes the getter's type.
 */
function emitAccessors(
  getters: readonly IRGetAccessor[],
  setters: readonly IRSetAccessor[],
  owner: Owner,
  contextOf: (isStatic: boolean) => JsEmitContext,
): void {
  const done = new Set<IRSetAccessor>();
  for (const getter of getters) {
    if (isComputed(getter)) {
      owner.sink.body.push(...commentLines("//", `Unsupported computed JavaScript member preserved in IR: ${getter.name}`, "  "));
      continue;
    }
    const context = contextOf(getter.isStatic);
    const setter = setters.find(
      (candidate) => !done.has(candidate) && candidate.isStatic === getter.isStatic && jsName(candidate) === jsName(getter),
    );
    if (setter) done.add(setter);
    const name = memberName(getter, owner, getter.isStatic);
    owner.used.add(`${getter.isStatic ? "static:" : ""}${name}`);
    const type = emitted(getter.type, context);
    let setterType: Emitted | undefined;
    if (setter) {
      const written = emitted(setter.parameter.type, context);
      setterType = written.text === type.text ? written : type;
      if (written.text !== type.text) {
        owner.sink.body.push(
          ...commentLines("//", `${jsName(getter)}: the setter takes the getter's type; TypeScript's is ${codeSpan(setter.parameter.type.originalText ?? written.text)}`, "  "),
        );
      }
    } else if (!getter.isStatic && owner.partnerSetters?.has(jsName(getter))) {
      owner.sink.body.push(...partnerSetterComment(jsName(getter)));
      setterType = type;
    }
    emitGetterLike({ name, key: jsName(getter), type, docs: docs(getter, "  ") }, getter.isStatic, owner, setterType);
  }
  for (const setter of setters) {
    if (done.has(setter)) continue;
    if (isComputed(setter)) {
      owner.sink.body.push(...commentLines("//", `Unsupported computed JavaScript member preserved in IR: ${setter.name}`, "  "));
      continue;
    }
    const context = contextOf(setter.isStatic);
    const name = memberName(setter, owner, setter.isStatic);
    owner.used.add(`${setter.isStatic ? "static:" : ""}${name}`);
    emitSetterOnly(name, jsName(setter), emitted(setter.parameter.type, context), setter.isStatic, owner);
  }
}

function indexKey(type: IRType, context: JsEmitContext): string {
  if (type.kind === TypeKind.String) return core("String", context);
  if (type.kind === TypeKind.Number) return core("int", context);
  if (type.kind === TypeKind.Unsupported && type.originalText === "symbol") return jsType("JSSymbol", context);
  return jsType("JSAny", context);
}

/** Index signatures as `operator []` and `operator []=`. */
function emitIndexSignatures(signatures: readonly IRIndexSignatures[], owner: Owner, context: JsEmitContext): void {
  if (signatures.length === 0) return;
  const keys = [...new Set(signatures.map((signature) => indexKey(signature.keyType, context)))];
  const values = [...new Set(signatures.map((signature) => emitType(signature.valueType, context)))];
  const key = keys.length === 1 ? keys[0] : jsType("JSAny", context);
  const value = values.length === 1 ? values[0] : jsAny(context).text;
  owner.sink.body.push(`  external ${value} operator [](${key} key);`);
  if (signatures.every((signature) => !signature.isReadonly)) {
    owner.sink.body.push(`  external void operator []=(${key} key, ${value} value);`);
  }
}

interface MemberSet {
  properties: readonly IRProperties[];
  methods: readonly IRMethod[];
  getAccessors: readonly IRGetAccessor[];
  setAccessors: readonly IRSetAccessor[];
  indexSignatures?: readonly IRIndexSignatures[];
}

function emitMembers(members: MemberSet, owner: Owner, context: JsEmitContext): void {
  const contextOf = (isStatic: boolean) => (isStatic ? owner.staticContext : context);
  for (const property of members.properties) emitProperty(property, owner, contextOf(property.isStatic));
  for (const method of members.methods) emitMethod(method, owner, contextOf(method.isStatic));
  emitAccessors(members.getAccessors, members.setAccessors, owner, contextOf);
  if (members.indexSignatures) emitIndexSignatures(members.indexSignatures, owner, context);
}

// ---------------------------------------------------------------------------
// Heritage

function heritageTarget(type: IRType, context: JsEmitContext) {
  const fqn = type.reference?.resolvedFQN;
  const target = fqn ? context.index.typeTarget(fqn) : undefined;
  return target?.kind === "type" ? target : undefined;
}

type Declaration = IRClass | IRInterface;

function parentsOf(declaration: Declaration): IRType[] {
  return declaration.kind === IRDeclKind.Class
    ? [declaration.extends, ...declaration.implements].filter((type): type is IRType => !!type)
    : declaration.extends;
}

/** Unwraps `Partial<T>`, `Required<T>` and `Readonly<T>` heritage wrappers to `T` (REL-007). */
function unwrapHeritageUtility(type: IRType, context: JsEmitContext): IRType {
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (identity && ["Partial", "Required", "Readonly"].includes(identity.qualifiedName) && type.genericArgs?.[0]) {
    return unwrapHeritageUtility(type.genericArgs[0], context);
  }
  return type;
}

/** A project class or interface an extension type can implement (not one that lowers to a typedef). */
function projectParent(
  type: IRType,
  context: JsEmitContext,
): { ir: Declaration; target: NonNullable<ReturnType<typeof heritageTarget>>; type: IRType } | undefined {
  const unwrapped = unwrapHeritageUtility(type, context);
  const target = heritageTarget(unwrapped, context);
  if (!target) return undefined;
  const ir = target.facet.ir;
  if (ir.kind === IRDeclKind.Class) return { ir: ir as IRClass, target, type: unwrapped };
  if (ir.kind === IRDeclKind.Interface && !isCallableOnly(ir as IRInterface, target.facet)) {
    return { ir: ir as IRInterface, target, type: unwrapped };
  }
  return undefined;
}

/** The project type a heritage type implements, seen through `Partial`, `Required` and `Readonly`. */
function heritageFqn(type: IRType, context: JsEmitContext): string | undefined {
  const parent = projectParent(type, context);
  if (parent) return parent.target.fqn;
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (identity && ["Partial", "Required", "Readonly"].includes(identity.qualifiedName) && type.genericArgs?.[0]) {
    return heritageFqn(type.genericArgs[0], context);
  }
  return undefined;
}

/** The Dart supertype a heritage type is, or undefined when it has none an extension type can implement. */
function heritageClause(type: IRType, context: JsEmitContext): string | undefined {
  if (projectParent(type, context)) return emitJsType(type, context);
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (!identity) return undefined;
  switch (identity.qualifiedName) {
    case "Partial":
    case "Required":
    case "Readonly":
      return type.genericArgs?.[0] ? heritageClause(type.genericArgs[0], context) : undefined;
  }
  const mapped = jsMapping(identity);
  if (!mapped) return undefined;
  // A JavaScript array, promise or primitive wrapper is represented by its own
  // type, not by `JSObject`: an extension type over `JSObject` cannot implement it.
  if (mapped.library === JS_INTEROP && mapped.name !== "JSObject" && mapped.name !== "JSFunction") return undefined;
  if (mapped.library === JS_INTEROP) return undefined;
  if (mapped.library === GENERATED_LIBRARY) return dateSupport(context);
  return context.plan.importName(PACKAGE_WEB, mapped.name);
}

interface Heritage {
  clauses: string[];
  dropped: string[];
  /** Supertypes left out because they already have this type among their own supertypes. */
  cyclic: string[];
  /** package:web supertypes left out because a project supertype already is a package:web type. */
  overlapping: string[];
  /** Supertypes left out because they reach a generic type another supertype reaches with other type arguments. */
  conflicting: string[];
  /** Project supertypes, with the environment their members are written in. */
  parents: { ir: Declaration; context: JsEmitContext; fqn: string }[];
}

function computeHeritage(types: readonly IRType[], context: JsEmitContext): Heritage {
  const heritage: Heritage = { clauses: [], dropped: [], cyclic: [], overlapping: [], conflicting: [], parents: [] };
  const self = context.currentFQN;
  const web: { clause: string; text: string }[] = [];
  const instantiated = new Map<string, string>();
  for (const type of types) {
    const clause = heritageClause(type, context);
    if (!clause) {
      heritage.dropped.push(type.originalText ?? type.name);
      continue;
    }
    // TypeScript allows a type to reach itself through its supertypes (an
    // interface extending `Partial` of a class that implements it, or a global
    // interface merged into the class it extends); an extension type cannot
    // implement itself, directly or through another type.
    const parentFqn = heritageFqn(type, context);
    if (self && parentFqn && reaches(parentFqn, self, context)) {
      heritage.cyclic.push(type.originalText ?? type.name);
      continue;
    }
    const parent = projectParent(type, context);
    if (parent) {
      // Dart forbids implementing one generic type with two sets of type
      // arguments; TypeScript allows it (pixi's `ViewContainer<GPU_DATA>
      // extends Container implements GPUDataOwner<GPU_DATA>`, where Container
      // is a `GPUDataOwner` already). The first supertype to reach it is kept.
      const ancestry = new Map<string, string>();
      genericAncestry(parent.type, parent, context, ancestry, new Set());
      if ([...ancestry].some(([fqn, args]) => instantiated.has(fqn) && instantiated.get(fqn) !== args)) {
        heritage.conflicting.push(type.originalText ?? type.name);
        continue;
      }
      for (const [fqn, args] of ancestry) instantiated.set(fqn, args);
    }
    if (isWebHeritage(type, context)) web.push({ clause, text: type.originalText ?? type.name });
    if (!heritage.clauses.includes(clause)) heritage.clauses.push(clause);
    if (parent) {
      heritage.parents.push({
        ir: parent.ir,
        fqn: parent.target.fqn,
        context: withSubstitution({ ...context, scope: new Map(context.scope) }, parent.ir.typeParams, parent.type.genericArgs, context),
      });
    }
  }
  // A package:web supertype next to a project supertype that is already a
  // package:web type (pixi's `FederatedMouseEvent extends FederatedEvent
  // implements MouseEvent`, where FederatedEvent implements UIEvent) brings
  // the DOM members in a second time, beside the project's own declarations
  // of them: Dart rejects the two, and the members' package:web signatures are
  // not known here to redeclare them. The project supertype is kept.
  const throughProject = heritage.parents.some((parent) => reachesWeb(parent.fqn, context));
  if (throughProject && web.length > 0) {
    heritage.overlapping.push(...web.map((entry) => entry.text));
    heritage.clauses = heritage.clauses.filter((clause) => !web.some((entry) => entry.clause === clause));
  }
  return heritage;
}

/** Every generic project type a supertype is or reaches, with the Dart text of its type arguments. */
function genericAncestry(
  type: IRType,
  parent: { ir: Declaration; target: { fqn: string } },
  context: JsEmitContext,
  into: Map<string, string>,
  seen: Set<string>,
): void {
  if (seen.has(parent.target.fqn)) return;
  seen.add(parent.target.fqn);
  const inner = withSubstitution({ ...context, scope: new Map(context.scope) }, parent.ir.typeParams, type.genericArgs, context);
  if (parent.ir.typeParams.length > 0) {
    const args = parent.ir.typeParams.map((parameter) => inner.scope.get(parameter.name) ?? "").join(", ");
    if (!into.has(parent.target.fqn)) into.set(parent.target.fqn, args);
  }
  for (const grand of parentsOf(parent.ir)) {
    const project = projectParent(grand, inner);
    if (project) genericAncestry(project.type, project, inner, into, seen);
  }
}

/** Whether a heritage type lowers to a package:web type. */
function isWebHeritage(type: IRType, context: JsEmitContext): boolean {
  if (projectParent(type, context)) return false;
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (!identity) return false;
  if (["Partial", "Required", "Readonly"].includes(identity.qualifiedName)) {
    return !!type.genericArgs?.[0] && isWebHeritage(type.genericArgs[0], context);
  }
  return jsMapping(identity)?.library === PACKAGE_WEB;
}

/** Whether a project type has a package:web type among its supertypes. */
function reachesWeb(fqn: string, context: JsEmitContext, seen = new Set<string>()): boolean {
  if (seen.has(fqn)) return false;
  seen.add(fqn);
  const target = context.index.typeTarget(fqn);
  if (target?.kind !== "type") return false;
  const ir = target.facet.ir;
  if (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface) return false;
  return parentsOf(ir as Declaration).some((parent) => {
    if (isWebHeritage(parent, context)) return true;
    const parentFqn = heritageFqn(parent, context);
    return parentFqn !== undefined && reachesWeb(parentFqn, context, seen);
  });
}

/**
 * The instance members a project type exposes, by member key, each with an
 * identity: the declaration it comes from, or the type itself where it
 * redeclares a member two of its supertypes both have. Two keys whose
 * identities differ are a Dart conflict in a type that implements both.
 */
function visibleMembers(
  declaration: Declaration,
  context: JsEmitContext,
  stack: Set<Declaration> = new Set(),
): Map<string, { identity: object; member: Member }> {
  const result = new Map<string, { identity: object; member: Member }>();
  if (stack.has(declaration)) return result;
  stack.add(declaration);
  for (const [key, member] of ownMembers(declaration, context)) result.set(key, { identity: identityOf(member), member });
  const inherited = new Map<string, { identity: object; member: Member }[]>();
  for (const parent of parentsOf(declaration)) {
    const project = projectParent(parent, context);
    if (!project) continue;
    const parentContext = withSubstitution({ ...context, scope: new Map(context.scope) }, project.ir.typeParams, project.type.genericArgs, context);
    for (const [key, entry] of visibleMembers(project.ir, parentContext, stack)) {
      const list = inherited.get(key) ?? [];
      if (!list.some((existing) => existing.identity === entry.identity)) list.push(entry);
      inherited.set(key, list);
    }
  }
  for (const [key, entries] of inherited) {
    if (result.has(key)) continue;
    // A conflict the type redeclares: the redeclaration is its own declaration.
    result.set(key, entries.length === 1 ? entries[0] : { identity: redeclaration(declaration, key), member: entries[0].member });
  }
  stack.delete(declaration);
  return result;
}

const redeclarations = new WeakMap<Declaration, Map<string, object>>();
function redeclaration(declaration: Declaration, key: string): object {
  let map = redeclarations.get(declaration);
  if (!map) redeclarations.set(declaration, (map = new Map()));
  let identity = map.get(key);
  if (!identity) map.set(key, (identity = { key }));
  return identity;
}

function identityOf(member: Member): object {
  return Array.isArray(member.member) ? member.member : member.member;
}

/** A type's own instance members by key: the JavaScript name, or `[]` for its index signatures. */
function ownMembers(declaration: Declaration, context: JsEmitContext): Map<string, Member> {
  const result = new Map<string, Member>();
  const add = (key: string, member: Member) => {
    if (!result.has(key)) result.set(key, member);
  };
  for (const property of declaration.properties) if (!property.isStatic && !isComputed(property)) add(jsName(property), { kind: "property", member: property, context });
  for (const method of declaration.methods) if (!method.isStatic && !isComputed(method)) add(jsName(method), { kind: "method", member: method, context });
  for (const getter of declaration.getAccessors) {
    if (getter.isStatic || isComputed(getter)) continue;
    const setter = declaration.setAccessors.find((candidate) => !candidate.isStatic && jsName(candidate) === jsName(getter));
    add(jsName(getter), { kind: "getter", member: getter, context, ...(setter ? { setter } : {}) });
  }
  for (const setter of declaration.setAccessors) if (!setter.isStatic && !isComputed(setter)) add(jsName(setter), { kind: "setter", member: setter, context });
  if (declaration.indexSignatures.length > 0) add("[]", { kind: "index", member: declaration.indexSignatures, context });
  return result;
}

/**
 * The members a type must redeclare: those two of its supertypes both have
 * from different declarations, which the type does not declare itself. The
 * nearest is restated, in the environment of the supertype it came through,
 * with its getter-setter partner.
 */
function conflictingMembers(declaration: Declaration, heritage: Heritage, partnerKeys: Set<string> = new Set()): Member[] {
  const own = new Set<string>();
  for (const key of ownMembers(declaration, heritage.parents[0]?.context ?? ({} as JsEmitContext)).keys()) own.add(key);
  const seen = new Map<string, { identity: object; member: Member }[]>();
  for (const parent of heritage.parents) {
    for (const [key, entry] of visibleMembers(parent.ir, parent.context)) {
      const list = seen.get(key) ?? [];
      if (!list.some((existing) => existing.identity === entry.identity)) list.push(entry);
      seen.set(key, list);
    }
  }
  const result: Member[] = [];
  for (const [key, entries] of seen) {
    if (own.has(key) || entries.length < 2) continue;
    result.push(entries[0].member);
    // A getter or setter alone would leave its partner to conflict on: restate a sibling of the same name too.
    if (entries[0].member.kind === "getter" && entries[0].member.setter) {
      result.push({ kind: "setter", member: entries[0].member.setter, context: entries[0].member.context });
    } else if (
      (entries[0].member.kind === "getter" ||
        (entries[0].member.kind === "property" && (entries[0].member.member as IRProperties).isReadonly)) &&
      entries.some((entry) => entry.member.kind === "setter" || (entry.member.kind === "property" && !(entry.member.member as IRProperties).isReadonly))
    ) {
      partnerKeys.add(key);
    } else if (entries[0].member.kind === "getter" || entries[0].member.kind === "setter") {
      const partnerKind = entries[0].member.kind === "getter" ? "setter" : "getter";
      for (const entry of entries) {
        if (entry.member.kind === partnerKind) {
          result.push(entry.member);
          break;
        }
      }
    }
  }
  return result;
}

/**
 * The keys `Owner.partnerSetters` describes. Dart lets an extension type's
 * getter hide inherited getters but not inherited setters: two of those from
 * different declarations conflict, and one whose type the getter's is not a
 * subtype of breaks the getter-setter rule.
 */
function partnerSetters(declaration: Declaration, heritage: Heritage, context: JsEmitContext): Set<string> {
  const result = new Set<string>();
  if (heritage.parents.length === 0) return result;
  const getters = new Map<string, string>();
  const setters = new Set<string>();
  for (const property of declaration.properties) {
    if (property.isStatic || isComputed(property)) continue;
    if (property.isReadonly) getters.set(jsName(property), propertyEmitted(property, context).text);
    else setters.add(jsName(property));
  }
  for (const getter of declaration.getAccessors) {
    if (!getter.isStatic && !isComputed(getter)) getters.set(jsName(getter), emitType(getter.type, context));
  }
  for (const setter of declaration.setAccessors) if (!setter.isStatic && !isComputed(setter)) setters.add(jsName(setter));
  for (const [key, getterType] of getters) {
    if (setters.has(key)) continue;
    const inherited = new Map<object, string>();
    for (const parent of heritage.parents) collectSetters(parent.ir, parent.context, key, inherited, new Set());
    if (inherited.size > 1 || [...inherited.values()].some((type) => type !== getterType)) result.add(key);
  }
  return result;
}

/** The nearest setter declarations for `key` along every heritage path, by declaration, with their Dart types. */
function collectSetters(
  declaration: Declaration,
  context: JsEmitContext,
  key: string,
  into: Map<object, string>,
  seen: Set<Declaration>,
): void {
  if (seen.has(declaration)) return;
  seen.add(declaration);
  const property = declaration.properties.find((member) => !member.isStatic && !member.isReadonly && !isComputed(member) && jsName(member) === key);
  if (property) {
    into.set(property, propertyEmitted(property, context).text);
    return;
  }
  const setter = declaration.setAccessors.find((member) => !member.isStatic && !isComputed(member) && jsName(member) === key);
  if (setter) {
    into.set(setter, emitType(setter.parameter.type, context));
    return;
  }
  for (const parent of parentsOf(declaration)) {
    const project = projectParent(parent, context);
    if (!project) continue;
    const parentContext = withSubstitution({ ...context, scope: new Map(context.scope) }, project.ir.typeParams, project.type.genericArgs, context);
    collectSetters(project.ir, parentContext, key, into, seen);
  }
}

function emitRedeclared(members: readonly Member[], owner: Owner): void {
  const setters = new Set(members.filter((entry) => entry.kind === "setter").map((entry) => entry.member));
  for (const entry of members) {
    const context: JsEmitContext = { ...entry.context, shadowed: owner.context.shadowed, needs: owner.context.needs };
    switch (entry.kind) {
      case "property":
        emitProperty(entry.member as IRProperties, owner, context);
        break;
      case "method":
        emitMethod(entry.member as IRMethod, owner, context);
        break;
      case "getter":
        emitAccessors([entry.member as IRGetAccessor], entry.setter && setters.has(entry.setter) ? [entry.setter] : [], owner, () => context);
        break;
      case "setter":
        if (members.some((other) => other.kind === "getter" && other.setter === entry.member)) break;
        emitAccessors([], [entry.member as IRSetAccessor], owner, () => context);
        break;
      case "index":
        emitIndexSignatures(entry.member as IRIndexSignatures[], owner, context);
        break;
    }
  }
}

/** Every Dart member name visible in a type's body, own and inherited, for type-name shadowing. */
function memberDartNames(declaration: Declaration, context: JsEmitContext, includeStatic: boolean, seen = new Set<Declaration>()): Set<string> {
  const names = new Set<string>();
  if (seen.has(declaration)) return names;
  seen.add(declaration);
  const add = (members: readonly (IRBindingName & { isStatic?: boolean })[]) => {
    for (const member of members) if (includeStatic || !member.isStatic) names.add(dartName(member));
  };
  add(declaration.properties);
  add(declaration.methods);
  add(declaration.getAccessors);
  add(declaration.setAccessors);
  for (const parent of parentsOf(declaration)) {
    const project = projectParent(parent, context);
    if (project) for (const name of memberDartNames(project.ir, context, false, seen)) names.add(name);
  }
  return names;
}

/** Instance member Dart names a static must not take: the type's own and its supertypes'. */
function instanceNames(declaration: Declaration, context: JsEmitContext): Set<string> {
  return memberDartNames(declaration, context, false);
}

/** A context mapping a declaration's type parameters to `JSAny?`, for its statics. */
function staticContextOf(typeParams: readonly { name: string }[], context: JsEmitContext): JsEmitContext {
  if (typeParams.length === 0) return context;
  const scope = new Map(context.scope);
  for (const parameter of typeParams) scope.set(parameter.name, jsAny(context).text);
  return { ...context, scope };
}

function droppedHeritageComment(heritage: Heritage): string[] {
  return [
    ...(heritage.dropped.length > 0
      ? commentLines("//", `Heritage with no Dart extension type to implement: ${heritage.dropped.join(", ")}`)
      : []),
    ...(heritage.cyclic.length > 0
      ? commentLines("//", `Heritage that already implements this type, left out: ${heritage.cyclic.join(", ")}`)
      : []),
    ...(heritage.conflicting.length > 0
      ? commentLines("//", `Heritage reaching a generic type another supertype reaches with other type arguments, left out: ${heritage.conflicting.join(", ")}`)
      : []),
    ...(heritage.overlapping.length > 0
      ? commentLines("//", `package:web heritage left out, as a project supertype already implements package:web: ${heritage.overlapping.join(", ")}`)
      : []),
  ];
}

function heritageDiagnostics(name: string, heritage: Heritage): EmitDiagnostic[] {
  return [
    ...heritage.dropped.map((text) => ({
      code: "HERITAGE_DROPPED" as const,
      name,
      message: `${name}: ${text} has no Dart extension type to implement`,
    })),
    ...heritage.conflicting.map((text) => ({
      code: "HERITAGE_GENERIC_CONFLICT" as const,
      name,
      message: `${name}: ${text} left out; another supertype reaches the same generic type with other type arguments, which Dart forbids`,
    })),
    ...heritage.overlapping.map((text) => ({
      code: "HERITAGE_OVERLAP" as const,
      name,
      message: `${name}: ${text} left out; a project supertype is already a package:web type, and the two would bring conflicting members`,
    })),
    ...heritage.cyclic.map((text) => ({
      code: "HERITAGE_CYCLE" as const,
      name,
      message: `${name}: ${text} already has ${name} among its supertypes; an extension type cannot implement itself`,
    })),
  ];
}

/**
 * Structural conformance: TypeScript accepts a `Vector3` wherever a
 * `Vector3Like` (`{ x; y; z }`) is expected, and Dart needs the extension type
 * to implement it. A named property-only shape is implemented when the type
 * provides every one of its properties, no less optional, writable where the
 * shape's is, with the same Dart type, and the shape has fewer properties.
 */
interface ShapeKeyMeta {
  optional: boolean;
  readonly: boolean;
}

const SHAPE_KEYS_CACHE = new WeakMap<object, Map<IRInterface, Map<string, ShapeKeyMeta>>>();

/**
 * Cached key/optionality/writability summary of a structural shape interface
 * (and its project parents). Used to reject non-matching `(class, shape)` pairs
 * in O(1) before walking heritage graphs or emitting types.
 */
function shapeKeys(declaration: IRInterface, index: JsEmitContext["index"]): Map<string, ShapeKeyMeta> {
  let byDecl = SHAPE_KEYS_CACHE.get(index);
  if (!byDecl) SHAPE_KEYS_CACHE.set(index, (byDecl = new Map()));
  const cached = byDecl.get(declaration);
  if (cached) return cached;
  const result = new Map<string, ShapeKeyMeta>();
  const collect = (decl: Declaration, seen: Set<Declaration>) => {
    if (seen.has(decl)) return;
    seen.add(decl);
    const setters = new Set<string>();
    for (const setter of decl.setAccessors) if (!setter.isStatic) setters.add(jsName(setter));
    for (const property of decl.properties) {
      if (property.isStatic) continue;
      const key = jsName(property);
      if (!result.has(key)) result.set(key, { optional: property.isOptional, readonly: property.isReadonly });
    }
    for (const getter of decl.getAccessors) {
      if (getter.isStatic) continue;
      const key = jsName(getter);
      if (!result.has(key)) result.set(key, { optional: false, readonly: !setters.has(key) });
    }
    for (const parent of parentsOf(decl)) {
      const fqn = parent.reference?.resolvedFQN;
      const target = fqn ? index.typeTarget(fqn) : undefined;
      if (target?.kind !== "type") continue;
      const ir = target.facet.ir;
      if (ir.kind === IRDeclKind.Class) collect(ir as IRClass, seen);
      else if (ir.kind === IRDeclKind.Interface && !isCallableOnly(ir as IRInterface, target.facet)) {
        collect(ir as IRInterface, seen);
      }
    }
  };
  collect(declaration, new Set());
  byDecl.set(declaration, result);
  return result;
}

function structuralConformances(declaration: Declaration, context: JsEmitContext): IRType[] {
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
    // Seen through `Partial` and the like: `interface Options extends
    // Partial<Texture>` already makes Options a supertype of Texture.
    if (reaches(self, shape.fqn, context, true) || reaches(shape.fqn, self, context, true)) continue;
    const required = providedProperties(ir, context);
    if (required.size >= provided.size) continue;
    const fits = [...required].every(([key, member]) => {
      const own = provided.get(key);
      if (!own) return false;
      if (own.optional && !member.optional) return false;
      if (own.readonly && !member.readonly) return false;
      return emitType(own.type, own.context) === emitType(member.type, member.context);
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

interface ProvidedProperty {
  type: IRType;
  context: JsEmitContext;
  optional: boolean;
  readonly: boolean;
}

function providedProperties(
  declaration: Declaration,
  context: JsEmitContext,
  into = new Map<string, ProvidedProperty>(),
  seen = new Set<Declaration>(),
): Map<string, ProvidedProperty> {
  if (seen.has(declaration)) return into;
  seen.add(declaration);
  const setters = new Set(declaration.setAccessors.filter((setter) => !setter.isStatic).map((setter) => jsName(setter)));
  for (const property of declaration.properties) {
    if (property.isStatic || into.has(jsName(property))) continue;
    into.set(jsName(property), { type: property.type, context, optional: property.isOptional, readonly: property.isReadonly });
  }
  for (const getter of declaration.getAccessors) {
    if (getter.isStatic || into.has(jsName(getter))) continue;
    into.set(jsName(getter), { type: getter.type, context, optional: false, readonly: !setters.has(jsName(getter)) });
  }
  for (const parent of parentsOf(declaration)) {
    const project = projectParent(parent, context);
    if (!project) continue;
    providedProperties(
      project.ir,
      withSubstitution({ ...context, scope: new Map(context.scope) }, project.ir.typeParams, project.type.genericArgs, context),
      into,
      seen,
    );
  }
  return into;
}

/**
 * Whether `from` reaches `to` through project heritage, and with `throughWrappers`
 * also through `Partial`, `Required` and `Readonly` supertypes.
 */
function reaches(
  from: string,
  to: string,
  context: JsEmitContext,
  throughWrappers = false,
  seen = new Set<string>(),
): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  const target = context.index.typeTarget(from);
  if (target?.kind !== "type") return false;
  const ir = target.facet.ir;
  if (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface) return false;
  return parentsOf(ir as Declaration).some((parent) => {
    const fqn = throughWrappers ? heritageFqn(parent, context) : parent.reference?.resolvedFQN;
    return fqn !== undefined && reaches(fqn, to, context, throughWrappers, seen);
  });
}

// ---------------------------------------------------------------------------
// Constructors

interface ConstructorOwner {
  name: string;
  fqn: string | undefined;
  typeParams: readonly IRTypeParam[];
}

/**
 * The context a construct signature is written in: its own type parameters
 * stand for the class's where the return type ties them to one, and are
 * documented typedefs otherwise (see the package:js backend).
 */
function constructorEnvironment(
  signature: IRConstructSignature,
  owner: ConstructorOwner,
  context: JsEmitContext,
): { context: JsEmitContext; degraded: string[] } {
  if (signature.typeParams.length === 0) return { context, degraded: [] };
  const own = new Set(signature.typeParams.map((parameter) => parameter.name));
  const position = new Map<string, number>();
  const returned = signature.returnType;
  if (owner.fqn !== undefined && returned?.kind === TypeKind.TypeReference && returned.reference?.resolvedFQN === owner.fqn) {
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
  const texts = new Map<string, string>();
  const degraded: string[] = [];
  for (const parameter of signature.typeParams) {
    const at = position.get(parameter.name);
    if (at !== undefined) {
      const classParameter = owner.typeParams[at];
      texts.set(parameter.name, context.scope.get(classParameter.name) ?? classParameter.dartName ?? classParameter.name);
      continue;
    }
    texts.set(parameter.name, constructorTypeParameter(context, owner.name, owner.fqn ?? owner.name, parameter.name));
    if (used.has(parameter.name)) degraded.push(parameter.name);
  }
  const scope = new Map(context.scope);
  for (const [name, text] of texts) scope.set(name, text);
  return { context: { ...context, scope }, degraded };
}

interface ConstructorPlan {
  callable: IRConstructSignature[];
  owner: ConstructorOwner;
  context: JsEmitContext;
  forbidden: boolean;
  hiddenBy?: "private" | "protected" | "abstract";
}

/**
 * The constructors a class can be called with from Dart: its own public ones,
 * or its superclass's when it declares none. An extension type inherits no
 * constructors, so inherited ones are restated.
 */
function constructorPlan(
  declaration: IRClass,
  context: JsEmitContext,
  fqn: string | undefined = context.currentFQN,
  seen = new Set<IRClass>(),
): ConstructorPlan {
  const owner: ConstructorOwner = { name: dartName(declaration), fqn, typeParams: declaration.typeParams };
  if (seen.has(declaration)) return { callable: [], owner, context, forbidden: false };
  seen.add(declaration);
  if (declaration.constructors.length > 0) {
    const callable = declaration.constructors.filter((ctor) => ctor.visibility !== "private" && ctor.visibility !== "protected");
    if (callable.length > 0) return { callable, owner, context, forbidden: false };
    const hiddenBy = declaration.constructors.some((ctor) => ctor.visibility === "private") ? "private" : "protected";
    return { callable, owner, context, forbidden: true, hiddenBy };
  }
  if (!declaration.extends) return { callable: [], owner, context, forbidden: false };
  const target = heritageTarget(declaration.extends, context);
  if (target?.facet.ir.kind !== IRDeclKind.Class) return { callable: [], owner, context, forbidden: false };
  const parent = target.facet.ir as IRClass;
  return constructorPlan(parent, withSubstitution(context, parent.typeParams, declaration.extends.genericArgs, context), target.fqn, seen);
}

function constructorLines(
  name: string,
  typeArgs: string,
  owner: ConstructorOwner,
  signatures: readonly IRConstructSignature[],
  context: JsEmitContext,
  through: Owner | undefined,
): { lines: string[]; diagnostics: EmitDiagnostic[] } {
  const lines: string[] = [];
  const diagnostics: EmitDiagnostic[] = [];
  signatures.forEach((signature, index) => {
    const ctorName = index === 0 ? name : `${name}.overload${index + 1}`;
    const environment = constructorEnvironment(signature, owner, context);
    if (environment.degraded.length > 0) {
      const inherited = owner.name === name ? "" : ` (inherited from ${owner.name})`;
      diagnostics.push({
        code: "CONSTRUCTOR_TYPE_PARAMETER_DEGRADED",
        name,
        message: `${name}: type parameter${environment.degraded.length > 1 ? "s" : ""} ${environment.degraded.join(", ")} of a construct signature${inherited} cannot be mapped to a type parameter of ${owner.name} (it must be a whole type argument of the return type ${owner.name}<…>); Dart constructors cannot be generic, so it is a documented typedef for JSAny?`,
      });
    }
    lines.push(...docs(signature, "  "));
    if (through) lines.push(...unsafeConstructor(ctorName, `${name}${typeArgs}`, signature.parameters, environment.context, through));
    else lines.push(`  external ${index === 0 ? "" : "factory "}${ctorName}(${formatParameters(signature.parameters, environment.context)});`);
  });
  return { lines, diagnostics };
}

/** A constructor of a class whose path `@JS` cannot spell: `new` on its object. */
function unsafeConstructor(
  ctorName: string,
  type: string,
  parameters: readonly IRParameter[],
  context: JsEmitContext,
  owner: Owner,
): string[] {
  useUnsafe(context);
  const { text, args, required } = unsafeArguments(parameters, context);
  const object = ownerObject(owner);
  const call = (list: string) =>
    `(${object} as ${jsType("JSFunction", context)}).callAsConstructorVarArgs<${type}>(${list})`;
  return argumentBody(`  factory ${ctorName}(${text})`, "  ", args, required, call, context);
}

// ---------------------------------------------------------------------------
// Declarations

function typeArguments(typeParams: readonly IRTypeParam[]): string {
  return typeParams.length > 0 ? `<${typeParams.map((parameter) => dartName(parameter)).join(", ")}>` : "";
}

/**
 * The representation field of an extension type, a private getter. Two
 * supertypes from one library whose fields shared a name would be two
 * inherited members of that name (a dart2js error), so each type names its own.
 */
export function representation(name: string): string {
  return `_$${name}`;
}

function extensionTypeHeader(name: string, typeParams: string, heritage: Heritage, context: JsEmitContext): string {
  const jsObject = jsType("JSObject", context);
  const clauses = [...heritage.clauses, jsObject];
  return `extension type ${name}${typeParams}._(${jsObject} ${representation(name)}) implements ${clauses.join(", ")}`;
}

function newOwner(
  name: string,
  segments: readonly string[],
  declaration: Declaration,
  context: JsEmitContext,
): { owner: Owner; inner: JsEmitContext } {
  const inner = withTypeParams(context, declaration.typeParams);
  const shadowed = memberDartNames(declaration, inner, true);
  const scoped: JsEmitContext = { ...inner, shadowed };
  return {
    inner: scoped,
    owner: {
      dartName: name,
      segments,
      expressible: isInteropPath(segments),
      context: scoped,
      staticContext: staticContextOf(declaration.typeParams, scoped),
      instanceNames: instanceNames(declaration, inner),
      used: new Set(),
      sink: { body: [], topLevel: [] },
    },
  };
}

export function emitClass(facet: SymbolFacet, context: JsEmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRClass;
  const name = dartName(declaration);
  const segments = jsSegments(facet, context);
  const { owner, inner } = newOwner(name, segments, declaration, context);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  const typeArgs = typeArguments(declaration.typeParams);
  const heritage = computeHeritage(
    [...parentsOf(declaration), ...structuralConformances(declaration, inner)],
    inner,
  );
  const diagnostics: EmitDiagnostic[] = [];

  const plan = constructorPlan(declaration, inner);
  if (declaration.isAbstract && !plan.forbidden) {
    plan.forbidden = true;
    plan.hiddenBy = "abstract";
  }
  if (!plan.forbidden) {
    const through = owner.expressible ? undefined : owner;
    if (plan.callable.length > 0) {
      const emitted = constructorLines(name, typeArgs, plan.owner, plan.callable, plan.context, through);
      owner.sink.body.push(...emitted.lines);
      diagnostics.push(...emitted.diagnostics);
    } else if (through) {
      owner.sink.body.push(...unsafeConstructor(name, `${name}${typeArgs}`, [], inner, owner));
    } else {
      owner.sink.body.push(`  external ${name}();`);
    }
  }
  owner.partnerSetters = partnerSetters(declaration, heritage, inner);
  emitMembers(declaration, owner, inner);
  emitRedeclared(conflictingMembers(declaration, heritage, owner.partnerSetters as Set<string>), owner);

  const path = segments.join(".");
  const lines = [
    ...docs(declaration),
    ...(plan.forbidden
      ? [
          plan.hiddenBy === "abstract"
            ? "/// Not constructible from Dart: it is an abstract TypeScript class."
            : `/// Not constructible from Dart: its TypeScript constructor is ${plan.hiddenBy}.`,
        ]
      : []),
    ...droppedHeritageComment(heritage),
    ...(owner.expressible ? [jsAnnotation(path)] : []),
    ...body(extensionTypeHeader(name, typeParams, heritage, inner), owner.sink.body),
    ...(owner.sink.topLevel.length > 0 ? ["", ...owner.sink.topLevel] : []),
  ];
  return { lines, diagnostics: [...heritageDiagnostics(name, heritage), ...diagnostics] };
}

function body(header: string, members: readonly string[]): string[] {
  return members.length === 0 ? [`${header} {}`] : [`${header} {`, ...members, "}"];
}

interface BagField {
  name: string;
  type: string;
  required: boolean;
}

/**
 * Named parameters of the object-literal factory, own properties first, then
 * inherited ones; undefined when the interface is not a property bag. A
 * property whose Dart name is not its JavaScript key is left out: the factory's
 * parameter names are the object's keys.
 */
function propertyBag(
  declaration: IRInterface,
  context: JsEmitContext,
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
    if (isComputed(property) || dartName(property) !== jsName(property) || OBJECT_MEMBERS.has(dartName(property))) {
      omitted.push(property.name);
      continue;
    }
    const type = emitted(property.type, context);
    fields.push({
      name: dartName(property),
      type: property.isOptional ? nullableEmitted(type) : type.text,
      required: !property.isOptional,
    });
  }
  for (const parent of declaration.extends) {
    const target = heritageTarget(parent, context);
    if (!target || target.facet.ir.kind !== IRDeclKind.Interface) return undefined;
    const parentIR = target.facet.ir as IRInterface;
    const inherited = propertyBag(parentIR, withSubstitution(context, parentIR.typeParams, parent.genericArgs, context), seen);
    if (!inherited) return undefined;
    for (const field of inherited.fields) if (!fields.some((existing) => existing.name === field.name)) fields.push(field);
    omitted.push(...inherited.omitted);
  }
  return { fields, omitted };
}

/** A callable-only interface: a `JSFunction` typedef documenting its TypeScript signature. */
function functionTypedef(name: string, typeParams: string, signatures: string[], jsDoc: string[], context: JsEmitContext): string[] {
  return [
    ...jsDoc,
    ...commentLines("///", `A JavaScript function: ${signatures.map(codeSpan).join(", or ")}. Pass a Dart function with \`.toJS\`.`),
    `typedef ${name}${typeParams} = ${jsType("JSFunction", context)};`,
  ];
}

function signatureText(signature: { typeParams: readonly IRTypeParam[]; parameters: readonly IRParameter[]; returnType?: IRType }): string {
  const typeParams = signature.typeParams.length > 0 ? `<${signature.typeParams.map((parameter) => parameter.name).join(", ")}>` : "";
  const parameters = signature.parameters
    .map((parameter) => `${parameter.isRest ? "..." : ""}${parameter.name}${parameter.isOptional ? "?" : ""}: ${parameter.type.originalText ?? parameter.type.name}`)
    .join(", ");
  return `${typeParams}(${parameters}) => ${signature.returnType?.originalText ?? signature.returnType?.name ?? "void"}`;
}

/**
 * A call signature beside members: a Dart `call` method, so the object is
 * callable in Dart as it is in JavaScript. dart:js_interop has no external
 * form for calling the object itself (an external `call` would read the
 * JavaScript `call` property), so the method applies the function through
 * `Reflect.apply`, passing only the arguments given. Dart methods cannot
 * overload: the first signature is bound.
 */
function emitCallSignatures(declaration: IRInterface, owner: Owner, context: JsEmitContext): void {
  const [first, ...others] = declaration.callSignatures;
  if (!first) return;
  if (owner.context.shadowed?.has("call")) {
    owner.sink.body.push(
      ...commentLines("//", `Call signature not bound (${signatureText(first)}): a member is named \`call\`.`, "  "),
    );
    return;
  }
  useUnsafe(context);
  const inner = withTypeParams(context, first.typeParams);
  const returned = emitted(first.returnType ?? VOID, inner);
  const { text, args, required } = unsafeArguments(first.parameters, inner);
  const reflect = `${context.plan.importName(JS_INTEROP, "globalContext")}.getProperty<${jsType("JSObject", context)}>(${keyExpression("Reflect")})`;
  const call = (list: string) => {
    const array = `${list}.toJS`;
    const head = `${reflect}.callMethodVarArgs`;
    const argsList = `<${jsAny(context).text}>[this, null, ${array}]`;
    return returned.text === "void"
      ? `${head}(${keyExpression("apply")}, ${argsList})`
      : fromJs(`${head}<${returned.js}>(${keyExpression("apply")}, ${argsList})`, returned);
  };
  owner.sink.body.push(
    ...docs(first, "  "),
    ...argumentBody(`  ${returned.text} call${emitTypeParams(first.typeParams, inner)}(${text})`, "  ", args, required, call, context, returned.text === "void"),
  );
  if (others.length > 0) {
    owner.sink.body.push(`  // ${others.length} further call signature(s) omitted: Dart methods cannot overload.`);
  }
}

const VOID: IRType = { kind: TypeKind.Void, name: "void", isNullable: false };

export function emitInterface(facet: SymbolFacet, context: JsEmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRInterface;
  const name = dartName(declaration);
  const hasRuntimeBinding = facet.namespace === "both";
  const plainInner = withTypeParams(context, declaration.typeParams);

  if (isCallableOnly(declaration, facet)) {
    return {
      lines: functionTypedef(
        name,
        emitTypeParams(declaration.typeParams, plainInner),
        declaration.callSignatures.map(signatureText),
        docs(declaration),
        context,
      ),
      diagnostics: [],
    };
  }

  const segments = jsSegments(facet, context);
  const { owner, inner } = newOwner(name, segments, declaration, context);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  const typeArgs = typeArguments(declaration.typeParams);
  const heritage = computeHeritage([...declaration.extends, ...structuralConformances(declaration, inner)], inner);
  const diagnostics: EmitDiagnostic[] = [];

  if (hasRuntimeBinding) {
    const ctorOwner: ConstructorOwner = { name, fqn: context.currentFQN, typeParams: declaration.typeParams };
    const emitted = constructorLines(
      name,
      typeArgs,
      ctorOwner,
      declaration.constructSignatures,
      inner,
      owner.expressible ? undefined : owner,
    );
    owner.sink.body.push(...emitted.lines);
    diagnostics.push(...emitted.diagnostics);
  } else {
    const bag = propertyBag(declaration, inner);
    if (bag && bag.fields.length + bag.omitted.length > 0) {
      if (bag.omitted.length > 0) {
        owner.sink.body.push(...commentLines("//", `Not parameters of the factory, whose parameter names are the JavaScript keys; set after construction: ${bag.omitted.join(", ")}`, "  "));
      }
      const params = bag.fields.map((field) => `${field.required ? "required " : ""}${field.type} ${field.name}`);
      if (params.length > 0) {
        owner.sink.body.push(`  external factory ${name}({${params.join(", ")}});`);
      } else {
        // A parameterless `external factory` compiles as `new Name()`, not `{}`;
        // create an empty JSObject literal instead (REL-002).
        owner.sink.body.push(`  factory ${name}() => ${name}._(${jsType("JSObject", inner)}());`);
      }
    }
    if (declaration.constructSignatures.length > 0) {
      diagnostics.push({
        code: "CONSTRUCT_SIGNATURE_UNSUPPORTED",
        name,
        message: `${name}: its construct signature is not bound; Dart cannot call a constructor through a type`,
      });
    }
  }
  owner.partnerSetters = partnerSetters(declaration, heritage, inner);
  emitMembers(declaration, owner, inner);
  emitCallSignatures(declaration, owner, inner);
  emitRedeclared(conflictingMembers(declaration, heritage, owner.partnerSetters as Set<string>), owner);

  const annotate = hasRuntimeBinding && owner.expressible;
  const lines = [
    ...docs(declaration),
    ...droppedHeritageComment(heritage),
    ...(annotate ? [jsAnnotation(segments.join("."))] : []),
    ...body(extensionTypeHeader(name, typeParams, heritage, inner), owner.sink.body),
    ...(owner.sink.topLevel.length > 0 ? ["", ...owner.sink.topLevel] : []),
  ];
  return { lines, diagnostics: [...heritageDiagnostics(name, heritage), ...diagnostics] };
}

/**
 * Members a project adds to a platform type: an extension on the Dart type it
 * lowers to (`extension WindowAugment on Window`), whose external members
 * `dart:js_interop` binds on the JavaScript object.
 */
export function emitAugmentation(facet: SymbolFacet, context: JsEmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRInterface | IRClass;
  const identity = declaration.hostAugmentation!;
  const mapped = jsMapping(identity);
  const name = `${dartName(declaration)}Augment`;
  const diagnostics: EmitDiagnostic[] = [];
  const label = mapped ? (mapped.library === GENERATED_LIBRARY ? `the generated ${mapped.name}` : `${mapped.name} from ${mapped.library}`) : "JSObject";
  const unsupported = (what: string) =>
    diagnostics.push({
      code: "AUGMENTATION_MEMBER_UNSUPPORTED",
      name: declaration.name,
      message: `${declaration.name}: ${what} cannot be added to ${label} and is not bound`,
    });
  const inner = withTypeParams(context, declaration.typeParams);
  const typeArguments = Array.from({ length: mapped?.typeArgs ?? 0 }, (_, index) => {
    const parameter = declaration.typeParams[index];
    return parameter ? (parameter.dartName ?? parameter.name) : jsAny(context).js;
  });
  const base = !mapped
    ? jsType("JSObject", context)
    : mapped.library === GENERATED_LIBRARY
      ? dateSupport(context)
      : mapped.library === JS_INTEROP
        ? jsType(mapped.name, context)
        : context.plan.importName(mapped.library, mapped.name);
  const receiver = typeArguments.length > 0 ? `${base}<${typeArguments.join(", ")}>` : base;

  const isPrimitiveReceiver =
    mapped?.library === JS_INTEROP &&
    (mapped.name === "JSString" || mapped.name === "JSNumber" || mapped.name === "JSBoolean");

  const instance = <M extends IRBindingName & { isStatic: boolean }>(members: readonly M[], what: string): M[] =>
    members.filter((member) => {
      if (member.isStatic) {
        unsupported(`static ${what} ${jsName(member)}`);
        return false;
      }
      if (isComputed(member)) {
        unsupported(`computed ${what} ${jsName(member)}`);
        return false;
      }
      // Primitive JS wrappers cannot be cast to JSObject for dart:js_interop_unsafe (REL-005).
      if (isPrimitiveReceiver && !isInteropKey(jsName(member))) {
        unsupported(`non-identifier ${what} ${jsName(member)}`);
        return false;
      }
      return true;
    });
  const members: MemberSet = {
    properties: instance(declaration.properties, "member"),
    methods: instance(declaration.methods, "method"),
    getAccessors: instance(declaration.getAccessors, "accessor"),
    setAccessors: instance(declaration.setAccessors, "accessor"),
  };
  const shadowed = new Set([...members.properties, ...members.methods, ...members.getAccessors, ...members.setAccessors].map(dartName));
  const scoped: JsEmitContext = { ...inner, shadowed };
  const owner: Owner = {
    dartName: name,
    segments: [],
    expressible: true,
    context: scoped,
    staticContext: scoped,
    instanceNames: new Set(),
    used: new Set(),
    sink: { body: [], topLevel: [] },
  };
  emitMembers(members, owner, scoped);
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
  if (parentsOf(declaration).length > 0) unsupported("an extends clause");
  const lines =
    owner.sink.body.length === 0
      ? commentLines("//", `${declaration.name} adds nothing Dart can express to ${label}.`)
      : [
          ...commentLines(
            "///",
            `Members this project adds to the JavaScript \`${identity.qualifiedName}\` (${label}), which TypeScript merges into its type.`,
          ),
          `extension ${name}${emitTypeParams(declaration.typeParams, scoped)} on ${receiver} {`,
          ...owner.sink.body,
          "}",
        ];
  return { lines, diagnostics };
}

export function emitFunction(facet: SymbolFacet, context: JsEmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRFunction;
  const inner = withTypeParams(context, declaration.typeParams);
  const segments = jsSegments(facet, context);
  const name = dartName(declaration);
  if (!isInteropPath(segments)) {
    const topLevel: string[] = [];
    const object = objectAt(topLevel, `_${name}$object`, segments.slice(0, -1), context);
    return {
      lines: [
        ...docs(declaration),
        ...unsafeMethod({ receiver: object, context }, "", "", name, segments[segments.length - 1], declaration),
        ...topLevel,
      ],
      diagnostics: [],
    };
  }
  return {
    lines: [
      ...docs(declaration),
      jsAnnotation(segments.join(".")),
      `external ${emitType(declaration.returnType, inner)} ${name}${emitTypeParams(declaration.typeParams, inner)}(${formatParameters(declaration.parameters, inner)});`,
    ],
    diagnostics: [],
  };
}

/** Variables as getter and setter pairs; a getter only for `const`. */
export function emitVariable(facet: SymbolFacet, context: JsEmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRVariable;
  const name = dartName(declaration);
  const type = emitted(declaration.type, context);
  const mutable = !declaration.isConst && declaration.declarationKind !== "const";
  const segments = jsSegments(facet, context);
  if (!isInteropPath(segments)) {
    const key = segments[segments.length - 1];
    const topLevel: string[] = [];
    const object = objectAt(topLevel, `_${name}$object`, segments.slice(0, -1), context);
    const site = { receiver: object, context };
    return {
      lines: [
        ...docs(declaration),
        unsafeGetter(site, "", name, key, type),
        ...(mutable ? [unsafeSetter(site, "", name, key, type)] : []),
        ...topLevel,
      ],
      diagnostics: [],
    };
  }
  const annotation = jsAnnotation(segments.join("."));
  const lines = [...docs(declaration), annotation, `external ${type.text} get ${name};`];
  if (mutable) lines.push(annotation, `external set ${name}(${type.text} value);`);
  return { lines, diagnostics: [] };
}

export function emitTypeAlias(facet: SymbolFacet, context: JsEmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRTypeAlias;
  const name = dartName(declaration);
  const inner = withTypeParams(context, declaration.typeParams);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  const any = jsAny(context).text;
  const degraded = (doc: string[]) => ({
    lines: [...docs(declaration), ...doc, `typedef ${name}${typeParams} = ${any};`],
    diagnostics: [],
  });
  if (declaration.type.kind === TypeKind.Unsupported) {
    const original = declaration.type.originalText;
    return degraded(original ? commentLines("///", `Unrepresentable in Dart: ${codeSpan(original)}`) : []);
  }
  if (typedefCycle(facet, context)) {
    const original = declaration.type.originalText ?? declaration.name;
    return degraded(commentLines("///", `Recursive TypeScript alias ${codeSpan(original)}; Dart typedefs cannot refer to themselves.`));
  }
  const unionDisplay = aliasUnionDisplay(declaration.type, inner);
  if (unionDisplay) {
    return degraded(commentLines("///", `A JavaScript union of ${codeSpan(unionDisplay)}; Dart has no union types.`));
  }
  if (declaration.type.kind === TypeKind.Function) {
    const fn = declaration.type;
    const lines = functionTypedef(
      name,
      typeParams,
      [signatureText({ typeParams: fn.typeParams ?? [], parameters: fn.parameters ?? [], returnType: fn.returnType })],
      docs(declaration),
      context,
    );
    if (fn.isNullable) lines[lines.length - 1] = lines[lines.length - 1].replace(/;$/, "?;");
    return { lines, diagnostics: [] };
  }
  return {
    lines: [...docs(declaration), `typedef ${name}${typeParams} = ${emitType(declaration.type, inner)};`],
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
 * A runtime enum is an extension type of static getters, one value type. A
 * const enum has no JavaScript object: its members are Dart constants.
 */
export function emitEnum(facet: SymbolFacet, context: JsEmitContext): EmittedDeclaration {
  const declaration = facet.ir as IREnum;
  const name = dartName(declaration);
  const valueType = enumValueType(declaration);
  const diagnostics: EmitDiagnostic[] = [];
  const typeText = valueType === "Object" ? jsAny(context).text : core(valueType, context);
  const value: Emitted =
    valueType === "num"
      ? { text: typeText, js: jsType("JSNumber", context), admitsNull: false }
      : valueType === "String"
        ? { text: typeText, js: jsType("JSString", context), admitsNull: false }
        : jsAny(context);

  if (declaration.isConst) {
    const lines: string[] = [];
    for (const member of declaration.members) {
      const literal = (() => {
        const raw = enumMemberValue(member);
        return raw === undefined ? undefined : dartLiteral(raw);
      })();
      if (literal === undefined) {
        lines.push(...commentLines("//", `${member.name}: no compile-time value`, "  "));
        diagnostics.push({
          code: "CONST_ENUM_MEMBER_WITHOUT_VALUE",
          name,
          message: `${name}.${jsName(member)} has no compile-time value and is omitted`,
        });
        continue;
      }
      const constType = valueType === "Object" ? "Object" : typeText;
      lines.push(...docs(member, "  "), `  static const ${constType} ${dartName(member)} = ${literal};`);
    }
    return {
      lines: [
        ...docs(declaration),
        "/// A TypeScript `const enum`: inlined at compile time, with no JavaScript object.",
        ...body(`abstract final class ${name}`, lines),
      ],
      diagnostics,
    };
  }

  const segments = jsSegments(facet, context);
  const owner: Owner = {
    dartName: name,
    segments,
    expressible: isInteropPath(segments),
    context,
    staticContext: context,
    instanceNames: new Set(),
    used: new Set(),
    sink: { body: [], topLevel: [] },
  };
  for (const member of declaration.members) {
    emitGetterLike({ name: dartName(member), key: jsName(member), type: value, docs: docs(member, "  ") }, true, owner);
  }
  const jsObject = jsType("JSObject", context);
  return {
    lines: [
      ...docs(declaration),
      ...(owner.expressible ? [jsAnnotation(segments.join("."))] : []),
      ...body(`extension type ${name}._(${jsObject} ${representation(name)}) implements ${jsObject}`, owner.sink.body),
      ...(owner.sink.topLevel.length > 0 ? ["", ...owner.sink.topLevel] : []),
    ],
    diagnostics,
  };
}

export function emitAnonymousDefault(facet: SymbolFacet): EmittedDeclaration {
  const kind = facet.ir.kind === IRDeclKind.Class ? "class" : "function";
  return {
    lines: [`// Skipped: anonymous default-exported ${kind}. It has no JavaScript name a binding could address.`],
    diagnostics: [
      {
        code: "ANONYMOUS_DEFAULT_NOT_BOUND",
        name: "default",
        message: `Anonymous default-exported ${kind} is not addressable through dart:js_interop`,
      },
    ],
  };
}

export { typeAdmitsNull };
