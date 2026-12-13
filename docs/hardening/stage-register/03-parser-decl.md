# 03 — Declaration Parsers

> **Locations (CA-22, HG-8).** `Where` columns record the location when the finding was made. `src/engine/emitter/old/` was deleted in S5 (`E-11b`); `Backend` (`src/engine/emitter/backend.ts`) is the seam and `src/engine/emitter/packagejs/` holds the current code. Mapping: `old/class.ts`, `old/interface.ts`, `old/enum.ts`, `old/function.ts`, `old/variable.ts` → `packagejs/declarations.ts`; `old/type/emit.ts` and `old/type/*` → `packagejs/types.ts`; library assembly → `packagejs/library.ts` and `packagejs/program.ts`.

Covers `src/engine/parser/{interface,class,function,variable,enum,typealias,index}.ts`.

These turn a ts-morph declaration node into IR. They are the *only* place source
fidelity can be captured — anything not recorded here is unrecoverable
downstream.

> **S3 closure:** `P-02`–`P-06`, `P-08`, `P-09`, `P-11` and `P-12` are fixed at
> the IR boundary. Declaration parsers share metadata and signature helpers,
> retain every call/construct overload, and use immutable parse scopes. See
> `test/decl/s3-ir.test.ts` and `def_files/synthetic/s3-complete.d.ts` for the
> executable acceptance contract. The post-S3 audit found one uncovered
> structural-position collision (`P-13`). The historical sections below retain
> the original evidence and failure modes.

---

## P-01 — Heritage clauses bypass `parseType`, so inheritance edges never reach the dep graph `[verified]` **[FIXED — S2]**

Class and interface heritage now route through `parseType` and are represented
as `IRType[]`, preserving generic arguments, qualified references and graph
edges. Focused tests cover generic `extends` and `implements`.

**`parser/interface.ts:19`**
```ts
let extenders = interfaceDecl.getExtends().map((e) => e.getText());
```
**`parser/class.ts:17-18`**
```ts
let extenders = classDecl.getExtends()?.getText();
let implementers = classDecl.getImplements().map((impl) => impl.getText());
```

`getText()` is raw source text. `parseType()` is never called, therefore
`collectTypeDep()` (which only fires from `parseType`'s `TypeReference` branch,
`parser/type/type.ts:41-43`) never runs for a base type.

### Repro

```ts
// derived.d.ts — base.d.ts deliberately unresolvable
export interface OnlyExtends extends BaseThing {}
export declare class OnlyDerives extends BaseCls {}
export interface UsesInProp { p: BaseThing; }
```

```
❌ Broken Link: ...::UsesInProp        ← property reference IS tracked
✅ Graph Verification Complete: 2 valid, 1 broken.
                                 ↑ OnlyExtends + OnlyDerives counted VALID
```

If heritage were tracked, all three would be broken. **The dependency graph is
missing every inheritance edge** — which is precisely the set of imports a
binding file most needs.

Re-verified before S2 with generic heritage: `Box extends Base<T> implements
Holder<T>, Named` records only `Box`'s non-heritage dependencies; `Child extends
Holder<string>, Named` records none. The IR retains only the raw strings, so the
generic arguments are unavailable to both linking and later emission.

Consequences: (a) `tools/graph.ts` renders a falsely-connected graph;
(b) import emission (`E-08`) will omit base-class imports.

**Fix direction:** parse heritage through `parseType` and store as `IRType[]`
(see `I-04`) — this fixes the dep tracking and the lost generic arguments in
one change.

---

## P-02 — Type parameters are captured for classes only, and never emitted `[verified]` **[FIXED — S3 IR]**

**`parser/class.ts:20`** — `classDecl.getTypeParameters().map(tp => tp.getName())`
is the *only* type-parameter capture in the codebase.

Not captured at all:

| Declaration | File | Consequence |
|---|---|---|
| `interface X<T>` | `parser/interface.ts` | `abstract class X{}` used as `X<num>` |
| `function f<T>()` | `parser/function.ts:7-35` | `external T f()` with `T` undeclared |
| `type A<T> = ...` | `parser/typealias.ts:6-13` | `typedef A = dynamic;` |
| `method<U>()` | `parser/{interface,class}.ts` | `Box<U> map(...)`, `U` undeclared |

Even the captured `IRClass.typeParams` is dropped by the emitter (`E-03`).

Also missing: constraints (`T extends Foo`) and defaults (`T = string`), which
`js_facade_gen` renders as `/*<K extends keyof A>*/` (ref §5.14).

---

## P-03 — Call signatures on interfaces are never read `[verified]` **[FIXED — S3 IR]**

`interfaceDecl.getCallSignatures()` is never called. `parser/interface.ts` reads
properties, methods, construct signatures, get/set accessors and index
signatures — but not call signatures.

```ts
interface Callable { (n: number): boolean; }
```
emits
```dart
@JS() @anonymous
abstract class Callable{}
extension CallableExtension on Callable {
}
```

The entire meaning of the declaration is silently discarded. `js_facade_gen`
§3.6/§3.7 renders these as `typedef bool F(num n);` /
`typedef B F<A, B>(A a);`.

Also blocks declaration augmentation: the `interface`+`var` merge pattern
(§4.1) requires reading `new(a: string, b: number): XType` from a type literal.

---

## P-04 — Enum member values are always strings `[verified]` **[FIXED — S3]**

**`parser/enum.ts:11`**
```ts
value: member.getInitializer()?.getText() ?? undefined,
```

`getText()` returns source text, so `A = 1` yields the string `"1"`, never the
number `1`. `IREnum.members[].value` is typed `string | number` but the number
branch is unreachable.

The emitter then switches on JS runtime type (`emitter/old/enum.ts:22-27`), so
`enum E { A = 1, B }` produces `String get A` and `dynamic get B` — two
different Dart types for members of the same enum. Confirmed in output.

**Fix direction:** record both the raw text and a parsed value + an
`isImplicit` flag; `js_facade_gen` §7.1/§7.3 emits `num` for all numeric members
regardless of explicit initialisers.

---

## P-05 — `isReadonly` on variables is always false `[inspection]` **[FIXED — S3]**

**`parser/variable.ts:15`**
```ts
let isReadonly = varDecls.hasModifier(ts.SyntaxKind.ReadonlyKeyword);
```

`readonly` is not a legal modifier on a `VariableDeclarationList` — it applies
to properties and index signatures. This predicate can never be true.
`isConst` (line 13-14) is correct.

Currently invisible because the variable emitter ignores both flags (`E-05`).

---

## P-06 — No JSDoc is captured anywhere except class constructors `[inspection]` **[FIXED — S3 IR]**

`getJsDocs()` appears exactly once, at **`parser/class.ts:89-93`**, and the
result is stored on `IRConstructor.jsDoc` — a field no emitter reads.

Every other declaration, property, method and parameter discards documentation.
`js_facade_gen` §11 emits `/// A` doc comments, translates `{@link x}` to
`[x]`, and strips `@param`/`@return` tags.

For a binding generator this is a significant DX loss: generated bindings have
no hover documentation in the IDE.

---

## P-07 — `this` return types resolve to `dynamic` `[verified]`

> **Resolved — S1.4, hardened by the pre-S5 fixture.** `this` becomes a
> `TypeReference` to the enclosing class/interface found through AST ancestors.
> The fixture later exposed that carrying only the written owner name was not
> enough after an interface-plus-variable constructor merge: `WidgetType`
> redirected to `Widget`, but fluent returns still emitted `WidgetType`.
> Parsed `this` nodes now also carry the enclosing declaration FQN, allowing
> the semantic redirect and linker to publish `resolvedDartName: "Widget"`.
> The complete fixture golden and Dart analyzer verify the correction.

Original finding follows.

`parseType` has no `ThisType` case (`parser/type/type.ts:66-190`), so
`bar(): this` falls to `default:` → `TypeKind.Any` → `dynamic`.

**Corpus frequency: ~1,100 occurrences** across `def_files/` — the single most
common construct that currently degrades. Fluent/builder APIs (three.js
especially) are pervasive.

Resolution is cheap: `this` in a member position means the enclosing
declaration's name, which is already available as `transpilerContext.currentFQN`.
`js_facade_gen` §3.10 does exactly this (`bar(): this` → `external Foo bar();`).

The ROADMAP schedules this for v0.7. The corpus says it should be much earlier.

---

## P-08 — Function/method return types are parsed outside the pushed FQN scope `[inspection]` **[FIXED — S3]**

**`parser/function.ts:9`** parses the return type *before* any scope push, while
parameters push `|paramName` (`:17-20`). A `TypeLiteral` in return position
therefore hoists to `Anon_<funcName>` while one in a parameter hoists to
`Anon_<funcName>_<paramName>`.

Not currently a collision (the names differ), but the scheme is asymmetric and
will collide once overload renaming introduces `f_1`, `f_2` sharing a scope.
Same pattern in `parser/interface.ts:48`, `parser/class.ts:50`.

---

## P-09 — `getConstructSignatures` on interfaces is stored with a fake name `[inspection]` **[FIXED — S3 IR]**

**`parser/interface.ts:108-114`** pushes `{ name: "constructor", ... }` into an
`IRMethod[]`. `IRInterface.constructors` is `IRMethod[]`, whereas
`IRClass.constructors` is `IRConstructor[]` — two different shapes for the same
concept. The interface emitter only ever reads `constructors[0]`
(`emitter/old/interface.ts:21-26`), silently dropping additional construct
signature overloads.

---

## P-10 — Static modifiers are captured for classes but hardcoded `false` for interfaces `[inspection]` **[FIXED — S4]**

Plain interface members remain correctly non-static. During supported
interface/value and constructor-companion merges, S4 clones variable-side
properties, methods, and accessors with `isStatic: true`; rendered tests prove
the transitional adapter emits them as static. Original finding follows.

`parser/class.ts` correctly reads `prop.isStatic()`, `method.isStatic()`, etc.
`parser/interface.ts` hardcodes `isStatic: false` at lines 37, 76, 113, 129, 148.

That is correct for a plain TS interface, but declaration augmentation (§4.2)
requires marking members that came from the `var` side as **static**. The IR
field exists and is ready; the linker will need to set it.

---

## P-11 — Parameter destructuring and default values are not represented `[inspection]` **[FIXED — S3 IR]**

`param.getName()` on a destructured parameter (`function x({p, d} = {})`)
returns a synthesised binding-pattern text. There is no `IRParameter` field for
an initialiser, so `function x(a = 42)` loses the default.

`js_facade_gen` §6.2 renders defaults as optional params (`external x([a, b]);`)
and §12.1 renders destructuring as `Object p_d /*{p = null, d = false}*/`.
Low frequency; noted for conformance completeness.

---

## P-12 — Classes drop index signatures entirely `[verified]` **[FIXED — S3 IR]**

`parseInterface` reads `interfaceDecl.getIndexSignatures()` and populates
`IRInterface.indexSignatures`. `parseClass` does neither: it never calls
`getIndexSignatures()`, and **`IRClass` has no field to hold them**. The
`IRIndexSignatures` type is imported at `parser/class.ts:5` and never used —
the import is the fossil of an intent that was not carried through.

```ts
declare class Bag { [key: string]: number; }
```

The index signature is gone before the IR exists, so no emitter rewrite can
recover it (design principle 3). Interfaces with the same member survive as far
as `E-14`, which at least emits a placeholder `operator []`.

Fix requires an IR change (`IRClass.indexSignatures`), so it lands with the
declaration work in S3, not as a parser patch.

---

## P-13 — Sibling inline shapes reuse one anonymous identity `[verified]` **[FIXED — S4]**

All recursive type positions now add deterministic child roles (`union_0`,
`arg_0`, `tuple_0`, `array_element`, wrapper roles, and member/signature roles).
Focused tests first reproduced the collision, then proved distinct siblings and
same-file-only semantic canonicalization with rewritten uses. Original finding
follows.

Immutable `ParseContext` fixed cross-parameter, return and overload collisions,
but `handleTypeLiterals` derives its hoist name only from the owning context.
Recursive children do not add a structural-position segment. Therefore:

```ts
declare function f(x: { a: string } | { b: number }): void;
```

registers two declarations named `Anon_f_overload_0_param_0_x`; both union
members then reference that same name. Current output contains duplicate Dart
classes and the distinct source shapes are semantically collapsed. The S3
fixture covered different owners, not sibling shapes within one type.

S4 must assign a deterministic identity to every structural position before it
canonicalises equivalent shapes. The canonical key must exclude locations,
JSDoc and linked target metadata; the quarantined transformer's
`JSON.stringify` hash is therefore unsafe to port.

---

## P-14 — `Anon_` spelling is treated as synthetic provenance `[verified]` **[FIXED — post-S4 review]**

S4 canonicalization selected any single-facet interface whose public name
started with `Anon_`. Two legal author declarations such as `Anon_A` and
`Anon_B` with the same shape could therefore collapse, deleting one declaration
and rewriting its uses.

Parser-hoisted facets now carry `synthetic: "anonymousType"`. Canonicalization
and value-shape merging consult that marker exclusively; public spelling has no
semantic meaning. The regression fixture proves two author-authored `Anon_`
interfaces survive with distinct references and no redirect.

---

## P-15 — Anonymous default declarations acquire fake source names `[verified]`

Both forms below are valid declaration-file syntax and produce zero TypeScript
diagnostics:

```ts
export default class { value: string }
export default function(value: string): number;
```

`parseClass` uses `Error_Class` only for its context but stores `name: ""`;
semantic naming turns that into `JS$binding`, and emission writes `@JS("")`.
`parseFunction` stores the invented name `anonFunc`, so emission targets a
nonexistent JavaScript export with `@JS("anonFunc")`. The absence of a source
name is lost as a semantic fact in the function case and inconsistently handled
in the class case.

Represent declaration anonymity explicitly while allocating a deterministic
Dart-only name. The S5 module backend must then bind `exportKind: "default"` to
the module's default export rather than treating either placeholder as a
JavaScript property name. Add named/anonymous default class and function cases
to the declaration-IR and emitter fixture before closing this finding.

---

## P-16 — `const enum` loses its compile-time-only semantics `[verified]`

`declarationModifiersOf` does not retain `ConstKeyword`, and `IREnum` has no
equivalent field. Consequently this valid declaration:

```ts
export declare const enum Mode { A = 1, B = 2 }
```

produces zero TypeScript diagnostics but becomes the same IR as a runtime enum.
The transitional emitter then generates `@JS("Mode")` and external static
getters. TypeScript const enums are consumed by inlining their values and do not
require a runtime enum object; an ambient declaration can therefore yield
bindings to properties that are absent in JavaScript.

Retain const-enum identity in the declaration IR. The backend must emit Dart
compile-time constants from the captured initializer values or explicitly
diagnose values it cannot evaluate, never assume a JavaScript enum object.
Cover ambient/exported const enums and computed members before closure.

---

## P-17 — Export assignments are absent from symbol and declaration IR `[verified]`

`processStatementDeclaration` deliberately ignores export statements, including
the `ExportAssignment` syntax kind used by both `export = value` and
`export default value`. The referenced declaration may still be registered,
but nothing records that it is the module object/default export rather than a
same-named JavaScript property.

This is not a rare syntax edge: the checked fixture corpus contains **690**
declaration files with `export =` and **222** with identifier-form default
exports. Lodash's per-function declarations and TypeScript's own
`export = ts` are representative. Without an export graph, S5 cannot choose the
correct module binding even when declaration parsing itself succeeds.

Add an explicit module-export IR/report model that distinguishes `export =`,
default assignment, named exports, and re-exports, retaining the target symbol
identity where the checker provides it. Validate callable CommonJS exports,
namespace/class exports, default identifier exports, and re-export chains before
the import/emitter design is locked.
