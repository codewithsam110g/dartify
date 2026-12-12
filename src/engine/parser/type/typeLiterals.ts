import * as ts from "ts-morph";
import { IRType, TypeKind } from "@ir/type";
import {
  IRGetAccessor,
  IRIndexSignatures,
  IRInterface,
  IRMethod,
  IRProperties,
  IRSetAccessor,
} from "@ir/interface";
import { IRDeclKind } from "@ir/declaration";
import { ParseContext } from "@parser/context";
import { nodeMetadata } from "@parser/metadata";
import { bindingNameOf } from "@parser/propertyKey";
import {
  parseCallSignature,
  parseConstructSignature,
  parseParameter,
  parseParameters,
  parseTypeParameters,
} from "@parser/signature";
import { parseType } from "./type";
import { freeTypeParameters } from "./typeScope";
import { forEachIRType } from "@ir/visit";
import { IRTypeParam } from "@ir/signature";

function holdsTypeLiteral(node: ts.Node): boolean {
  return ts.Node.isTypeLiteral(node) || node.getDescendantsOfKind(ts.SyntaxKind.TypeLiteral).length > 0;
}

export function handleTypeLiterals(
  node: ts.TypeLiteralNode,
  depth: number,
  context: ParseContext,
): IRType {
  if (node.getMembers().length === 0) {
    return {
      ...nodeMetadata(node),
      kind: TypeKind.Any,
      name: TypeKind.Any,
      isNullable: false,
    };
  }

  const properties: IRProperties[] = node
    .getProperties()
    .map((property, index) => {
      const memberContext = context.child(
        `property_${index}_${property.getName()}`,
      );
      return {
        ...nodeMetadata(property),
        ...bindingNameOf(property),
        type: parseType(property.getTypeNode(), depth + 1, memberContext),
        isReadonly: property.isReadonly(),
        isOptional: property.hasQuestionToken(),
        isStatic: false,
        isAbstract: false,
      };
    });

  const methods: IRMethod[] = node.getMethods().map((method, index) => {
    const memberContext = context.child(`method_${index}_${method.getName()}`);
    return {
      ...nodeMetadata(method),
      ...bindingNameOf(method),
      typeParams: parseTypeParameters(method, memberContext, depth),
      parameters: parseParameters(method, memberContext, depth),
      returnType: parseType(
        method.getReturnTypeNode(),
        depth + 1,
        memberContext.child("return"),
      ),
      isOptional: method.hasQuestionToken(),
      isStatic: false,
      isAbstract: false,
    };
  });

  const callSignatures = node
    .getCallSignatures()
    .map((signature, index) =>
      parseCallSignature(signature, context.child(`call_${index}`), depth),
    );

  const constructSignatures = node
    .getConstructSignatures()
    .map((signature, index) =>
      parseConstructSignature(
        signature,
        context.child(`constructor_${index}`),
        true,
        depth,
      ),
    );

  const getAccessors: IRGetAccessor[] = node
    .getGetAccessors()
    .map((accessor, index) => {
      const memberContext = context.child(
        `getter_${index}_${accessor.getName()}`,
      );
      return {
        ...nodeMetadata(accessor),
        ...bindingNameOf(accessor),
        type: parseType(
          accessor.getReturnTypeNode(),
          depth + 1,
          memberContext,
        ),
        isStatic: false,
        isAbstract: false,
      };
    });

  const setAccessors: IRSetAccessor[] = node
    .getSetAccessors()
    .map((accessor, index) => {
      const memberContext = context.child(
        `setter_${index}_${accessor.getName()}`,
      );
      return {
        ...nodeMetadata(accessor),
        ...bindingNameOf(accessor),
        parameter: parseParameter(
          accessor.getParameters()[0],
          memberContext,
          depth,
        ),
        isStatic: false,
        isAbstract: false,
      };
    });

  const indexSignatures: IRIndexSignatures[] = node
    .getIndexSignatures()
    .map((signature, index) => {
      const memberContext = context.child(`indexSig_${index}`);
      return {
        ...nodeMetadata(signature),
        keyType: parseType(
          signature.getKeyTypeNode(),
          depth + 1,
          memberContext.child("key"),
        ),
        valueType: parseType(
          signature.getReturnTypeNode(),
          depth + 1,
          memberContext.child("value"),
        ),
        isReadonly: signature.isReadonly(),
      };
    });

  const [filePath, scopePath] = context.scopeFQN.split("::");
  const anonymousName = `Anon_${anonymousStem(scopePath || "Global")}`;
  const anonymousFQN = `${filePath}::${anonymousName}`;

  const anonymousInterface: IRInterface = {
    ...nodeMetadata(node),
    kind: IRDeclKind.Interface,
    modifiers: {
      exportKind: "none",
      isDeclare: false,
      isAmbient: node.getSourceFile().isDeclarationFile(),
    },
    name: anonymousName,
    typeParams: [],
    extends: [],
    properties,
    methods,
    callSignatures,
    constructSignatures,
    getAccessors,
    setAccessors,
    indexSignatures,
  };

  // The literal is hoisted out of the signature it was written in, so the type
  // parameters of that signature that it uses go with it as its own: the hoisted
  // declaration is generic over them and every use passes them on.
  const used = new Set<string>();
  forEachIRType(anonymousInterface, (type) => {
    if (type.kind === TypeKind.TypeReference && !type.reference && !type.host) used.add(type.name);
  });
  // Only what the literal's lowering mentions: a parameter that appears in
  // nothing but an unrepresentable construct (`keyof T`) is not part of any
  // Dart type the declaration states.
  const free = freeTypeParameters(node).filter((parameter) => used.has(parameter.getName()));
  // A bound that names another parameter (`T extends U`) needs it declared too.
  for (const parameter of free) {
    const constraint = parameter.getConstraint();
    if (!constraint || holdsTypeLiteral(constraint)) continue;
    for (const dependency of freeTypeParameters(constraint)) {
      if (!free.includes(dependency)) free.push(dependency);
    }
  }
  free.sort((a, b) => a.getPos() - b.getPos());
  anonymousInterface.typeParams = free.map((parameter, index): IRTypeParam => {
    const constraint = parameter.getConstraint();
    return {
      ...nodeMetadata(parameter),
      name: parameter.getName(),
      // A bound is carried so the declaration's own uses of the parameter satisfy
      // the bounds of the types they name (`Mesh<T>` needs `T extends Geometry`).
      // One that holds a literal of its own is not: parsing it again would hoist
      // that literal again, and `T extends { next: T }` would never end.
      ...(constraint && !holdsTypeLiteral(constraint)
        ? {
            constraint: parseType(
              constraint,
              depth + 1,
              context.child(`freeTypeParam_${index}_${parameter.getName()}`).child("constraint"),
            ),
          }
        : {}),
    };
  });

  context.registerHoisted(anonymousFQN, anonymousInterface);

  return {
    ...nodeMetadata(node),
    kind: TypeKind.TypeReference,
    name: anonymousName,
    isNullable: false,
    genericArgs: free.map((parameter) => ({
      kind: TypeKind.TypeReference,
      name: parameter.getName(),
      isNullable: false,
      genericArgs: [],
    })),
    reference: {
      writtenName: anonymousName,
      lookup: { kind: "checker", candidates: [anonymousFQN] },
    },
  };
}

/**
 * Scope segments the parsers write, each a fixed tag word followed by a fixed
 * number of parts: an index, and for some a source name. With every source
 * name made of letters and digits only, the readable `_`-joined stem parses
 * back to exactly one scope path.
 */
const NAMED_SEGMENT = /^(?:method|getter|setter|param|freeTypeParam|typeParam|property)_\d+_(.*)$/;
const INDEXED_SEGMENT =
  /^(?:indexSig|union|tuple|intersection|arg|generic_arg|call|constructor|heritage|implements|overload)_\d+$/;
const PLAIN_SEGMENT =
  /^(?:key|value|return|extends|constraint|default|array_element|rest_inner|parenthesized_inner|operator_inner)$/;
const PLAIN_NAME = /^[A-Za-z0-9]+$/;

/**
 * The name a hoisted object literal takes, from the scope it was written in.
 *
 * The readable stem joins the scope's segments with `_` and drops what a Dart
 * identifier cannot spell, which is not one-to-one: `A` and `A$` both read
 * `A`, and a source name holding `_` can read like a segment boundary. Two
 * literals with one stem would share one FQN, and the second would silently
 * become the first (CA-25). So a stem keeps its readable form only when it
 * parses back to a single scope path, and otherwise carries a hash of the
 * exact scope after a `$`, which no readable stem contains.
 */
export function anonymousStem(scopePath: string): string {
  const segments = scopePath.split("|");
  const readable = segments.join("_").replace(/[^a-zA-Z0-9_]/g, "");
  return isLossless(segments) ? readable : `${readable}$${fnv1a(scopePath)}`;
}

function isLossless(segments: readonly string[]): boolean {
  let tagsStarted = false;
  for (const segment of segments) {
    const named = NAMED_SEGMENT.exec(segment);
    if (named) {
      if (!PLAIN_NAME.test(named[1])) return false;
      tagsStarted = true;
    } else if (INDEXED_SEGMENT.test(segment) || PLAIN_SEGMENT.test(segment)) {
      tagsStarted = true;
    } else if (tagsStarted || !PLAIN_NAME.test(segment)) {
      // A declaration path segment (module scope, declaration name) after a
      // tag, or one that is not letters and digits.
      return false;
    }
  }
  return true;
}

/** FNV-1a over UTF-16 code units, as eight hex digits. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
