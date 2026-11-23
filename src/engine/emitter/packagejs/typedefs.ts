import { SymbolFacet } from "@/symbol";
import { IRDeclKind } from "@ir/declaration";
import { IRInterface } from "@ir/interface";
import { IRType } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import type { ProgramIndex } from "./program";

/**
 * Which declarations become a Dart `typedef`, and whether a typedef refers back
 * to itself. Read from the IR alone, so type lowering and declaration emission
 * can both ask without depending on each other.
 */

/** Whether an interface is only a call signature: a Dart function typedef. */
export function isCallableOnly(declaration: IRInterface, facet: SymbolFacet): boolean {
  return (
    facet.namespace !== "both" &&
    declaration.callSignatures.length > 0 &&
    declaration.properties.length === 0 &&
    declaration.methods.length === 0 &&
    declaration.getAccessors.length === 0 &&
    declaration.setAccessors.length === 0 &&
    declaration.constructSignatures.length === 0 &&
    declaration.indexSignatures.length === 0
  );
}

const cycles = new WeakMap<ProgramIndex, Map<SymbolFacet, boolean>>();

/**
 * Whether a typedef-emitting declaration (alias or callable interface) refers
 * back to itself through other typedef-emitting declarations. Dart rejects
 * every such cycle (`TYPE_ALIAS_CANNOT_REFERENCE_ITSELF`), so the declaration is
 * a `dynamic` typedef. Cached per program index: use sites ask at every reference.
 */
export function typedefCycle(facet: SymbolFacet, context: { index: ProgramIndex }): boolean {
  let known = cycles.get(context.index);
  if (!known) cycles.set(context.index, (known = new Map()));
  const cached = known.get(facet);
  if (cached !== undefined) return cached;
  const result = findCycle(facet, context.index);
  known.set(facet, result);
  return result;
}

function findCycle(start: SymbolFacet, index: ProgramIndex): boolean {
  const seen = new Set<SymbolFacet>();
  const stack: SymbolFacet[] = [start];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const fqn of typedefReferences(current)) {
      const next = index.typeFacet(fqn);
      if (!next) continue;
      if (next === start || next.ir === start.ir) return true;
      if (seen.has(next) || !emitsTypedef(next)) continue;
      seen.add(next);
      stack.push(next);
    }
  }
  return false;
}

function emitsTypedef(facet: SymbolFacet): boolean {
  if (facet.ir.kind === IRDeclKind.TypeAlias) return true;
  return facet.ir.kind === IRDeclKind.Interface && isCallableOnly(facet.ir as IRInterface, facet);
}

function typedefReferences(facet: SymbolFacet): string[] {
  const types: IRType[] = [];
  if (facet.ir.kind === IRDeclKind.TypeAlias) types.push((facet.ir as IRTypeAlias).type);
  else if (facet.ir.kind === IRDeclKind.Interface) {
    for (const signature of (facet.ir as IRInterface).callSignatures) {
      types.push(signature.returnType, ...signature.parameters.map((parameter) => parameter.type));
    }
  }
  const result: string[] = [];
  const visit = (type: IRType | undefined) => {
    if (!type) return;
    if (type.reference?.resolvedFQN) result.push(type.reference.resolvedFQN);
    type.genericArgs?.forEach(visit);
    type.unionTypes?.forEach(visit);
    type.intersectionTypes?.forEach(visit);
    type.tupleTypes?.forEach(visit);
    visit(type.elementType);
    visit(type.returnType);
    type.parameters?.forEach((parameter) => visit(parameter.type));
  };
  types.forEach(visit);
  return result;
}
