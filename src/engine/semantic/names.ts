import { IRClass } from "@ir/class";
import { IRDeclKind, IRDeclarationUnion } from "@ir/declaration";
import { IREnum } from "@ir/enum";
import { IRFunction } from "@ir/function";
import {
  IRGetAccessor,
  IRInterface,
  IRMethod,
  IRProperties,
  IRSetAccessor,
} from "@ir/interface";
import { IRBindingName } from "@ir/node";
import {
  IRCallSignature,
  IRConstructSignature,
  IRParameter,
  IRTypeParam,
} from "@ir/signature";
import { IRTypeAlias } from "@ir/typealias";
import { TypeKind } from "@ir/type";
import { forEachIRType } from "@ir/visit";
import { Symbol, SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { legalDartName } from "./keywords";
import { SemanticReport } from "./types";

/**
 * `publicNames` maps a top-level FQN to the only name its module exports it
 * under (HD-18): that name, not the declaration's own, is its Dart name.
 */
export function assignSemanticNames(
  draft: ReadonlyMap<string, readonly Symbol[]>,
  report: SemanticReport,
  publicNames: ReadonlyMap<string, string> = new Map(),
): void {
  renameOverloads(draft, report);
  for (const [fqn, group] of draft) {
    for (const symbol of group) {
      for (const facet of symbol.facets) {
        assignMemberNames(fqn, facet.ir, report);
        assignNestedNames(facet.ir, report);
      }
    }
  }
  allocateTopLevelNames(draft, report, publicNames);
}

function renameOverloads(
  draft: ReadonlyMap<string, readonly Symbol[]>,
  report: SemanticReport,
): void {
  for (const [fqn, group] of draft) {
    const symbol = group[0];
    const functions = symbol.facets.filter(
      (facet) => facet.ir.kind === IRDeclKind.Function,
    );
    if (functions.length > 1) {
      const ordered = [...functions].sort(bySourceOrder);
      ordered.forEach((facet, index) => {
        const declaration = facet.ir as IRFunction;
        declaration.dartName = `${declaration.name}_${index + 1}`;
        declaration.jsName = declaration.name;
      });
      report.overloadGroupsRenamed++;
      report.overloadsRenamed += ordered.length;
    }

    for (const facet of symbol.facets) {
      if (
        facet.ir.kind !== IRDeclKind.Class &&
        facet.ir.kind !== IRDeclKind.Interface
      ) {
        continue;
      }
      const declaration = facet.ir as IRClass | IRInterface;
      collapseDuplicateKeys(fqn, declaration, report);
      const groups = new Map<string, IRMethod[]>();
      for (const method of declaration.methods) {
        // By the key bound, not the spelling: `"f"()` and `f()` overload one
        // property (PLN-008).
        const key = `${method.isStatic ? "static" : "instance"}\u0000${memberKey(method)}`;
        const overloads = groups.get(key) ?? [];
        overloads.push(method);
        groups.set(key, overloads);
      }
      for (const methods of groups.values()) {
        if (methods.length < 2) continue;
        methods.forEach((method, index) => {
          method.dartName = `${method.name}_${index + 1}`;
          // The parser already read the key a quoted or numeric name binds.
          method.jsName ??= method.name;
        });
        report.overloadGroupsRenamed++;
        report.overloadsRenamed += methods.length;
      }
    }
  }
}

interface TopLevelEntry {
  facet: SymbolFacet;
  forcedDualValue: boolean;
  preferred: string;
  scopeSegments: string[];
  /** The name is the declaration's public API name, so it is allocated first. */
  isPublicName: boolean;
}

function allocateTopLevelNames(
  draft: ReadonlyMap<string, readonly Symbol[]>,
  report: SemanticReport,
  publicNames: ReadonlyMap<string, string>,
): void {
  const byFile = new Map<string, TopLevelEntry[]>();
  for (const [fqn, group] of draft) {
    const symbol = group[0];
    const hasSeparateType = symbol.facets.some(
      (facet) => facet.namespace === "type",
    );
    const hasSeparateValue = symbol.facets.some(
      (facet) => facet.namespace === "value",
    );
    const isDual = hasSeparateType && hasSeparateValue;
    const publicName = publicNames.get(fqn);
    for (const facet of symbol.facets) {
      if (!facet.emit) continue;
      const sourceName = publicName ?? facet.ir.name;
      const context = facet.namespace === "value" ? "value" : "type";
      const escaped = legalDartName(sourceName, context);
      if (escaped !== sourceName) report.keywordRenames++;
      // Overload groups were named `<name>_<n>` before the public name was known.
      const preassigned =
        publicName && facet.ir.dartName?.startsWith(`${facet.ir.name}_`)
          ? `${escaped}${facet.ir.dartName.slice(facet.ir.name.length)}`
          : facet.ir.dartName;
      const forcedDualValue = isDual && facet.namespace === "value";
      const preferred = forcedDualValue
        ? withJSPrefix(preassigned ?? escaped)
        : preassigned ?? escaped;
      const entry: TopLevelEntry = {
        facet,
        forcedDualValue,
        preferred,
        scopeSegments: dartScopeSegments(facet),
        isPublicName: publicName !== undefined,
      };
      const file = sourceFileOfFQN(fqn);
      const entries = byFile.get(file) ?? [];
      entries.push(entry);
      byFile.set(file, entries);
    }
  }

  for (const entries of byFile.values()) {
    const used = new Set<string>();
    entries.sort((a, b) => {
      const aScoped = a.scopeSegments.length > 0 ? 1 : 0;
      const bScoped = b.scopeSegments.length > 0 ? 1 : 0;
      return (
        Number(b.isPublicName) - Number(a.isPublicName) ||
        aScoped - bScoped ||
        bySourceOrder(a.facet, b.facet)
      );
    });
    for (const entry of entries) {
      const allocated = allocateName(
        entry.preferred,
        entry.scopeSegments,
        used,
        (candidate) =>
          generatedCompanionNames(entry.facet, candidate).every(
            (name) => !used.has(name),
          ),
      );
      entry.facet.ir.dartName = allocated;
      entry.facet.ir.jsName = entry.facet.ir.name;
      if (entry.forcedDualValue) report.dualFacetRenames++;
      if (
        allocated !== entry.preferred &&
        entry.scopeSegments.length > 0 &&
        !allocated.match(/_\d+$/)
      ) {
        report.namespaceRenames++;
      }
      used.add(allocated);
      for (const companion of generatedCompanionNames(entry.facet, allocated)) {
        used.add(companion);
      }
    }
  }
}

function allocateName(
  preferred: string,
  scopeSegments: readonly string[],
  used: ReadonlySet<string>,
  additionalAvailability: (candidate: string) => boolean = () => true,
): string {
  const available = (candidate: string) =>
    !used.has(candidate) && additionalAvailability(candidate);
  if (available(preferred)) return preferred;
  for (let count = 1; count <= scopeSegments.length; count++) {
    const prefix = scopeSegments.slice(-count).join("_");
    // Scope segments come from namespace names and module specifiers such as
    // `"3d-kit"`; the composite must be revalidated as a public Dart
    // identifier, never trusted (`E-30`).
    const candidate = legalDartName(`${prefix}_${preferred}`, "type");
    if (available(candidate)) return candidate;
  }
  let suffix = 2;
  while (!available(`${preferred}_${suffix}`)) suffix++;
  return `${preferred}_${suffix}`;
}

function generatedCompanionNames(
  facet: SymbolFacet,
  declarationName: string,
): string[] {
  if (facet.ir.kind === IRDeclKind.Interface) {
    // A backend may emit an augmentation of a host type as an extension of
    // its own (HD-22); its name is reserved so nothing else takes it.
    return (facet.ir as IRInterface).hostAugmentation
      ? [`${declarationName}Extension`, `${declarationName}Augment`]
      : [`${declarationName}Extension`];
  }
  if (facet.ir.kind === IRDeclKind.Class && (facet.ir as IRClass).hostAugmentation) {
    // The same, for an augmenting interface folded with its value companion
    // (HD-23): the class the merge builds is never emitted when the host type
    // maps to an SDK type, but the extension takes its place.
    return [`${declarationName}Extension`, `${declarationName}Augment`];
  }
  if (facet.ir.kind === IRDeclKind.Enum) {
    // A member the enum's class cannot hold, or one read through `js_util`
    // (HD-27), is emitted top-level as `Enum_member`; which ones is the
    // emitter's call, so every member's name is reserved (DAR-007's class).
    const declaration = facet.ir as IREnum;
    return [
      `${declarationName}Enum`,
      ...(declaration.isConst
        ? []
        : declaration.members.map((member) => `${declarationName}_${member.dartName ?? member.name}`)),
    ];
  }
  if (facet.ir.kind === IRDeclKind.Class) {
    const declaration = facet.ir as IRClass;
    const generated = classNeedsInteropExtension(declaration)
      ? [`${declarationName}Extension`]
      : [];
    for (const member of [
      ...declaration.properties,
      ...declaration.methods,
      ...declaration.getAccessors,
      ...declaration.setAccessors,
    ]) {
      // A static member is emitted top-level as `Owner_member` when it is
      // renamed, when an inherited instance member takes its name in Dart, or
      // when the owner's path is read through `js_util` (HD-27). The last two
      // depend on the heritage chain and the route plan, which are the
      // emitter's, so every static reserves its name (DAR-007).
      if (member.isStatic && !isComputedMemberName(member.name)) {
        generated.push(
          `${declarationName}_${member.dartName ?? member.name}`,
        );
      }
    }
    return [...new Set(generated)];
  }
  return [];
}

function classNeedsInteropExtension(declaration: IRClass): boolean {
  return [
    ...declaration.properties,
    ...declaration.methods,
    ...declaration.getAccessors,
    ...declaration.setAccessors,
  ].some(
    (member) =>
      !member.isStatic &&
      !isComputedMemberName(member.name) &&
      (member.dartName ?? member.name) !== (member.jsName ?? member.name),
  );
}

function dartScopeSegments(facet: SymbolFacet): string[] {
  return facet.origin.scopes.flatMap((scope) => {
    if (scope.kind === "global") return [];
    const raw =
      scope.kind === "namespace" ? scope.jsSegments : [scope.specifier];
    return raw
      .flatMap((segment) => segment.split(/[./\\]+/))
      .map((segment) => segment.replace(/[^A-Za-z0-9_$]/g, "_"))
      .filter(Boolean);
  });
}

function withJSPrefix(name: string): string {
  return name.startsWith("JS$") ? name : `JS$${name}`;
}

function assignMemberNames(
  ownerFQN: string,
  declaration: IRDeclarationUnion,
  report: SemanticReport,
): void {
  if (declaration.kind === IRDeclKind.Enum) {
    const owner = declaration as IREnum;
    // Members are static on the enum's class: its own name and every `Object`
    // member name conflict (CA-04, CA-05).
    allocateMemberGroups(
      ownerFQN,
      owner.members.map((member) => [member]),
      report,
      (_nodes, name) =>
        name === owner.name ||
        name === legalDartName(owner.name, "type") ||
        OBJECT_MEMBER_NAMES.has(name),
    );
    return;
  }
  if (
    declaration.kind !== IRDeclKind.Class &&
    declaration.kind !== IRDeclKind.Interface
  ) {
    return;
  }

  const owner = declaration as IRClass | IRInterface;
  const groups: IRBindingName[][] = [
    ...owner.properties.map((property) => [property]),
    ...owner.methods.map((method) => [method]),
  ];
  const accessors = new Map<string, IRBindingName[]>();
  for (const accessor of [...owner.getAccessors, ...owner.setAccessors]) {
    const key = `${accessor.isStatic ? "static" : "instance"}\u0000${memberKey(accessor)}`;
    const values = accessors.get(key) ?? [];
    values.push(accessor);
    accessors.set(key, values);
  }
  groups.push(...accessors.values());
  allocateMemberGroups(ownerFQN, groups, report, (nodes, name) =>
    reservedMemberName(owner, nodes, name),
  );
}

/**
 * Names a member of a Dart class cannot take though they are legal
 * identifiers (CA-04, CA-05):
 *
 * - the class's own name, which Dart reads as a constructor;
 * - a member of `Object` (`toString`, `hashCode`, `runtimeType`,
 *   `noSuchMethod`), unless the member is a valid override of it. Every Dart
 *   class inherits these, so any other declaration under the name is an
 *   invalid override, and a static one conflicts with the inherited member.
 *
 * Only `toString` can be a valid override: a non-static method returning a
 * non-null `String` whose parameters are all optional. `hashCode` is an `int`
 * getter, which a TypeScript `number` (`num`) cannot override.
 */
const OBJECT_MEMBER_NAMES: ReadonlySet<string> = new Set([
  "hashCode",
  "noSuchMethod",
  "runtimeType",
  "toString",
]);

function reservedMemberName(
  owner: IRClass | IRInterface,
  nodes: readonly IRBindingName[],
  name: string,
): boolean {
  if (name === owner.name || name === legalDartName(owner.name, "type")) return true;
  // An augmentation of a platform type is an extension on the SDK type, where
  // the emitter reports an `Object` member instead of binding it (HD-23).
  if (owner.hostAugmentation) return false;
  // dart2js compiles a call of an instance member named `call` on an interop
  // type as an invocation of the object itself (`call$1`), so a JavaScript
  // method named `call` is bound under another name, through an extension
  // (PLN-012). A call signature's `call` (§3.8) is not a member and keeps it.
  if (name === "call") return nodes.some((node) => !(node as { isStatic?: boolean }).isStatic);
  if (!OBJECT_MEMBER_NAMES.has(name)) return false;
  return !(name === "toString" && nodes.length === 1 && isToStringOverride(owner, nodes[0]));
}

function isToStringOverride(owner: IRClass | IRInterface, node: IRBindingName): boolean {
  const method = owner.methods.find((candidate) => candidate === node);
  if (!method || method.isStatic || method.typeParams.length > 0) return false;
  if (method.returnType.kind !== TypeKind.String || method.returnType.isNullable) return false;
  return method.parameters.every((parameter) => parameter.isOptional || parameter.isRest);
}

function allocateMemberGroups(
  ownerFQN: string,
  groups: readonly IRBindingName[][],
  report: SemanticReport,
  reserved: (nodes: readonly IRBindingName[], name: string) => boolean = () => false,
): void {
  const used = new Set<string>();
  for (const nodes of groups) {
    const sourceName = nodes[0].name;
    const preassigned = nodes[0].dartName;
    const preferred = preassigned ?? sourceName;
    let escaped = legalDartName(preferred, "member");
    if (reserved(nodes, escaped)) escaped = `JS$${escaped}`;
    if (escaped !== preferred) report.keywordRenames++;
    const allocated = allocateName(escaped, [], used);
    for (const node of nodes) {
      node.dartName = allocated;
      // Its own spelling: one group can hold two spellings of a key (PLN-008).
      node.jsName ??= node.name;
    }
    used.add(allocated);

    if (isComputedMemberName(sourceName)) {
      addMemberDiagnostic(
        report,
        "UNSUPPORTED_COMPUTED_MEMBER",
        ownerFQN,
        `Computed member '${sourceName}' is preserved in IR but not emitted by the package:js backend`,
      );
    }
  }
}

function isComputedMemberName(name: string): boolean {
  return name.startsWith("[") && name.endsWith("]");
}

function addMemberDiagnostic(
  report: SemanticReport,
  code: "UNSUPPORTED_COMPUTED_MEMBER",
  ownerFQN: string,
  message: string,
): void {
  if (
    report.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === code &&
        diagnostic.ownerFQN === ownerFQN &&
        diagnostic.message === message,
    )
  ) {
    return;
  }
  report.diagnostics.push({
    code,
    ownerFQN,
    action: "preservedUnsupported",
    message,
  });
}

function assignNestedNames(
  declaration: IRDeclarationUnion,
  report: SemanticReport,
): void {
  const seen = new Set<object>();
  const renameTypeParams = (parameters: readonly IRTypeParam[]) => {
    for (const parameter of parameters) {
      if (seen.has(parameter)) continue;
      seen.add(parameter);
      const name = legalDartName(parameter.name, "type");
      if (name !== parameter.name) report.keywordRenames++;
      parameter.dartName = name;
      parameter.jsName = parameter.name;
    }
  };
  const renameParameters = (parameters: readonly IRParameter[]) => {
    const used = new Set<string>();
    for (const parameter of parameters) {
      if (seen.has(parameter)) continue;
      seen.add(parameter);
      const preferred = legalDartName(parameter.name, "parameter");
      if (preferred !== parameter.name) report.keywordRenames++;
      const name = allocateName(preferred, [], used);
      parameter.dartName = name;
      parameter.jsName = parameter.name;
      used.add(name);
    }
  };
  const renameSignatures = (
    signatures: readonly (IRCallSignature | IRConstructSignature)[],
  ) => {
    for (const signature of signatures) {
      renameTypeParams(signature.typeParams);
      renameParameters(signature.parameters);
    }
  };

  if (declaration.kind === IRDeclKind.Function) {
    const value = declaration as IRFunction;
    renameTypeParams(value.typeParams);
    renameParameters(value.parameters);
  } else if (
    declaration.kind === IRDeclKind.Class ||
    declaration.kind === IRDeclKind.Interface
  ) {
    const value = declaration as IRClass | IRInterface;
    renameTypeParams(value.typeParams);
    for (const method of value.methods) {
      renameTypeParams(method.typeParams);
      renameParameters(method.parameters);
    }
    if (declaration.kind === IRDeclKind.Class) {
      renameSignatures((value as IRClass).constructors);
    } else {
      const interfaceValue = value as IRInterface;
      renameSignatures(interfaceValue.callSignatures);
      renameSignatures(interfaceValue.constructSignatures);
    }
    for (const setter of value.setAccessors) {
      renameParameters([setter.parameter]);
    }
  } else if (declaration.kind === IRDeclKind.TypeAlias) {
    renameTypeParams((declaration as IRTypeAlias).typeParams);
  }

  forEachIRType(declaration, (type) => {
    renameTypeParams(type.typeParams ?? []);
    renameParameters(type.parameters ?? []);
  });
}

function bySourceOrder(a: SymbolFacet, b: SymbolFacet): number {
  return a.origin.sourceOrder - b.origin.sourceOrder;
}

function semanticKeyOf(member: IRBindingName & { type?: unknown }): string {
  return JSON.stringify(member.type ?? null);
}

/** The JavaScript key a member binds: its decoded `jsName`, else its spelling. */
function memberKey(node: IRBindingName): string {
  return node.jsName ?? node.name;
}

/**
 * Members whose spellings differ but bind one JavaScript key (`a\u0062` and
 * `"ab"`) are one property: TypeScript merges them, and two Dart members for
 * one key bind it twice under two names (PLN-008). The first declaration
 * stays; a later property or accessor of the same kind and staticness is
 * dropped, with a diagnostic when its type differs.
 */
function collapseDuplicateKeys(
  ownerFQN: string,
  declaration: IRClass | IRInterface,
  report: SemanticReport,
): void {
  const collapse = <T extends IRBindingName & { isStatic: boolean }>(members: T[]): T[] => {
    const seen = new Map<string, T>();
    return members.filter((member) => {
      const key = `${member.isStatic ? "static" : "instance"}\u0000${memberKey(member)}`;
      const first = seen.get(key);
      if (!first) {
        seen.set(key, member);
        return true;
      }
      if (semanticKeyOf(first) !== semanticKeyOf(member)) {
        report.diagnostics.push({
          code: "DUPLICATE_MEMBER_KEY",
          ownerFQN,
          action: "dropped",
          message: `'${member.name}' binds the same key as '${first.name}' (${JSON.stringify(memberKey(member))}); the first declaration is kept`,
        });
      }
      return false;
    });
  };
  declaration.properties = collapse(declaration.properties);
  declaration.getAccessors = collapse(declaration.getAccessors);
  declaration.setAccessors = collapse(declaration.setAccessors);
}
