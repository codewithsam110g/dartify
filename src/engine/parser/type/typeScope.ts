import * as ts from "ts-morph";

/**
 * Which type parameters a piece of a declaration refers to, read off the
 * syntax tree and the declaration each name resolves to. The type parser keeps
 * a lexical type parameter as a bare reference with no target (it is not a
 * dependency), so these two questions have to be answered where the tree is
 * still there: what `this` stands for, and what a hoisted object type closes
 * over.
 */

type ThisOwner = ts.ClassDeclaration | ts.InterfaceDeclaration;

/** The class or interface a `this` type belongs to. */
export function thisOwnerOf(node: ts.Node): ThisOwner | undefined {
  return node.getFirstAncestor(
    (ancestor): ancestor is ThisOwner =>
      ts.Node.isClassDeclaration(ancestor) || ts.Node.isInterfaceDeclaration(ancestor),
  );
}

/** The type-parameter declaration `name` refers to from `node`, if it is one. */
function declarationOfTypeParameter(
  node: ts.Node,
  name: ts.Node,
): ts.TypeParameterDeclaration | undefined {
  const bySymbol = name.getSymbol()?.getDeclarations().find(ts.Node.isTypeParameterDeclaration);
  if (bySymbol) return bySymbol;
  // The checker has no symbol for a name in a snippet it cannot resolve: the
  // nearest enclosing declaration of that name decides.
  const written = name.getText();
  for (const ancestor of node.getAncestors()) {
    const parameters = (
      ancestor as ts.Node & { getTypeParameters?: () => ts.TypeParameterDeclaration[] }
    ).getTypeParameters?.();
    const found = parameters?.find((parameter) => parameter.getName() === written);
    if (found) return found;
  }
  return undefined;
}

/**
 * The type parameters a `this` type is the owner's type with: `Box<T>` for
 * `this` in `class Box<T>`. None when a signature between the `this` and its
 * owner declares a parameter of the same name: the owner's would then be
 * unreachable by name, and the owner stays raw rather than closing over the wrong
 * one.
 */
export function thisTypeParameters(node: ts.Node): ts.TypeParameterDeclaration[] {
  const owner = thisOwnerOf(node);
  if (!owner) return [];
  const own = owner.getTypeParameters();
  if (own.length === 0) return [];
  const shadowed = new Set<string>();
  for (const ancestor of node.getAncestors()) {
    if (ancestor === owner) break;
    const parameters = (
      ancestor as ts.Node & { getTypeParameters?: () => ts.TypeParameterDeclaration[] }
    ).getTypeParameters?.();
    for (const parameter of parameters ?? []) shadowed.add(parameter.getName());
  }
  return own.some((parameter) => shadowed.has(parameter.getName())) ? [] : own;
}

function isWithin(inner: ts.Node, outer: ts.Node): boolean {
  return inner.getPos() >= outer.getPos() && inner.getEnd() <= outer.getEnd();
}

/**
 * The type parameters `root` uses that are declared outside it, in source
 * order: the ones a hoisted object type must be generic over. A parameter the
 * root declares itself (a method's `<U>`) is not free, and one only mentioned
 * inside a nested literal is, because that literal's own hoisting passes it on
 * from here.
 */
export function freeTypeParameters(root: ts.Node): ts.TypeParameterDeclaration[] {
  const found = new Set<ts.TypeParameterDeclaration>();
  const consider = (declaration: ts.TypeParameterDeclaration | undefined) => {
    if (declaration && !isWithin(declaration, root)) found.add(declaration);
  };
  const visit = (node: ts.Node) => {
    if (ts.Node.isTypeReference(node)) {
      const name = node.getTypeName();
      // A qualified name is a namespace member, never a type parameter.
      if (ts.Node.isIdentifier(name)) consider(declarationOfTypeParameter(node, name));
    } else if (ts.Node.isThisTypeNode(node)) {
      thisTypeParameters(node).forEach(consider);
    }
  };
  visit(root);
  root.forEachDescendant((node) => {
    visit(node);
  });
  return [...found].sort((a, b) => a.getPos() - b.getPos());
}
