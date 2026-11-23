import * as ts from "ts-morph";
import { IREnum, IREnumInitializer } from "@ir/enum";
import { IRDeclKind } from "@ir/index";
import { declarationModifiersOf, nodeMetadata } from "./metadata";
import { bindingNameOf } from "./propertyKey";
import { withoutNumericSeparators } from "./type/literals";

function enumInitializer(
  member: ts.EnumMember,
  implicitValue: number | undefined,
): IREnumInitializer {
  const initializer = member.getInitializer();
  const computedValue = member.getValue();
  if (!initializer) {
    return {
      kind: "implicit",
      ...(computedValue ?? implicitValue) !== undefined
        ? { computedValue: computedValue ?? implicitValue }
        : {},
    };
  }

  const text = initializer.getText();
  if (
    ts.Node.isStringLiteral(initializer) ||
    ts.Node.isNoSubstitutionTemplateLiteral(initializer)
  ) {
    // The scanner's decoded value, not the source text between the quotes: an
    // escape (`"a\"b"`, `"\x41"`) is only read correctly by the code that
    // knows every one of them.
    return { kind: "string", text, value: initializer.getLiteralValue() };
  }

  if (
    ts.Node.isNumericLiteral(initializer) ||
    (ts.Node.isPrefixUnaryExpression(initializer) &&
      ts.Node.isNumericLiteral(initializer.getOperand()))
  ) {
    return {
      kind: "number",
      text,
      value:
        typeof computedValue === "number"
          ? computedValue
          : Number(withoutNumericSeparators(text)),
    };
  }

  return {
    kind: "computed",
    text,
    ...(computedValue !== undefined ? { computedValue } : {}),
  };
}

export function parseEnum(declaration: ts.EnumDeclaration): IREnum {
  let nextImplicitValue: number | undefined = 0;
  const members = declaration.getMembers().map((member) => {
    const initializer = enumInitializer(member, nextImplicitValue);
    const value =
      initializer.kind === "number" || initializer.kind === "string"
        ? initializer.value
        : initializer.computedValue;
    nextImplicitValue = typeof value === "number" ? value + 1 : undefined;
    return {
      ...nodeMetadata(member),
      ...bindingNameOf(member),
      initializer,
    };
  });

  return {
    ...nodeMetadata(declaration),
    kind: IRDeclKind.Enum,
    modifiers: declarationModifiersOf(declaration),
    name: declaration.getName(),
    isConst: declaration.isConstEnum(),
    members,
  };
}
