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
  const safeScopeName = (scopePath || "Global")
    .replace(/["']/g, "")
    .replace(/\|/g, "_")
    .replace(/[^a-zA-Z0-9_]/g, "");
  const anonymousName = `Anon_${safeScopeName}`;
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
