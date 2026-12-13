import * as ts from "ts-morph";
import { IRType, TypeKind, UnsupportedReason } from "@ir/type";
import { makeUnsupported } from "./unsupported";
import { declarationFQN } from "@/symbol/fqn";
import { thisOwnerOf, thisTypeParameters } from "./typeScope";

/**
 * `this` as a type — the polymorphic receiver type.
 *
 * Dart has no equivalent, so this resolves to the enclosing class or interface
 * by name, which is what `js_facade_gen` does (§3.10:
 * `interface Foo { bar(): this }` → `external Foo bar();`). The covariance is
 * lost — a subclass's `bar()` still reports the base type — but the alternative
 * is `dynamic`, and a named supertype is strictly more useful than that.
 *
 * The owner is found by walking ancestors rather than by parsing a generated
 * FQN. Recovering "the enclosing *type*" from scope text means guessing which
 * segment is a type — the AST already knows.
 *
 * In a generic owner it is the owner with its own type parameters
 * (`class Box<T> { clone(): this }` is `Box<T>`). They are written as the
 * lexical references they are, so a subclass or implementer that inherits the
 * member reads them through the arguments its heritage gave them, and in an
 * augmentation of a lib type they become that type's arguments (`List<T>`). A
 * signature between the `this` and its owner that declares a parameter of the
 * same name hides the owner's: the owner is then raw (`typeScope.ts`).
 *
 * With no enclosing type — `this` inside a bare type literal, say — there is
 * nothing to name, so it stays `Unsupported` and gets a documented typedef.
 */
export function handleThisType(node: ts.TypeNode): IRType {
  const owner = thisOwnerOf(node);

  const name = owner?.getName();
  if (!owner || !name) {
    return makeUnsupported(node, UnsupportedReason.ThisType);
  }

  const ownerFQN = declarationFQN(owner, name);

  return {
    kind: TypeKind.TypeReference,
    name,
    isNullable: false,
    genericArgs: thisTypeParameters(node).map((parameter) => ({
      kind: TypeKind.TypeReference,
      name: parameter.getName(),
      isNullable: false,
      genericArgs: [],
    })),
    ...(ownerFQN
      ? {
        reference: {
          writtenName: name,
          lookup: { kind: "checker" as const, candidates: [ownerFQN] },
        },
      }
      : {}),
  };
}
