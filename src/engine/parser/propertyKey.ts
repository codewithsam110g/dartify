import * as ts from "ts-morph";
import { IRBindingName } from "@ir/node";

/**
 * The JavaScript property key a name denotes, as the syntax tree states it:
 * the decoded value of a string literal (`"q\"t"` is `q"t`), the canonical
 * key of a numeric one (`0x10` is `"16"`, `1e3` is `"1000"`, `1.50` is
 * `"1.5"`), the cooked text of an identifier (`a\u0062` is `ab`). Source text
 * is never sliced or pattern-matched for this (`DAR-013`, `T-11`): an escape
 * is only decoded by the scanner that knows every one of them.
 *
 * Undefined for names that denote no fixed key: a computed name (D-25 keeps
 * those, symbols included, unsupported) and a private `#name`.
 */
export function propertyKeyOf(nameNode: ts.Node): string | undefined {
  // The scanner's own cooked `text`: a string literal's decoded value, an identifier's unescaped name,
  // and a numeric literal's `"" + +source`, which is exactly JavaScript's Number-to-String, so the key
  // the runtime uses. (`NumericLiteral.getLiteralValue()` is not used: it reads `1e21` as `1`.)
  if (
    ts.Node.isIdentifier(nameNode) ||
    ts.Node.isStringLiteral(nameNode) ||
    ts.Node.isNumericLiteral(nameNode)
  ) {
    return nameNode.compilerNode.text;
  }
  if (ts.Node.isBigIntLiteral(nameNode)) return String(nameNode.getLiteralValue());
  return undefined;
}

/**
 * A member's `name` (its source spelling, D-11) and, when the key it binds
 * differs from that spelling, `jsName`: the exact key at run time. A quoted
 * name `"a-b"` and a numeric one `0x10` always differ; a plain identifier
 * never does, so its `jsName` stays for the semantic layer to fill as before.
 */
export function bindingNameOf(member: {
  getName(): string;
  getNameNode(): ts.Node;
}): Pick<IRBindingName, "name" | "jsName"> {
  const name = member.getName();
  const key = propertyKeyOf(member.getNameNode());
  return key !== undefined && key !== name ? { name, jsName: key } : { name };
}
