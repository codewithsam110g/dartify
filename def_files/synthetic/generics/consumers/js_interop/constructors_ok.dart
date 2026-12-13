// Must analyze CLEAN: ../constructors_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
// Type arguments are JavaScript types (`JSString`, `JSNumber`, ...), because a generic extension type's
// parameters are bounded by `JSAny?`; values cross with `.toJS`.
import 'dart:js_interop';

import 'package:dc/js_interop/generics/constructors.dart';
import 'package:dc/js_interop/generics/constructors_sub.dart';

void main() {
  // `new <U>(x: U): Foo<U>`.
  final Foo<JSString> foo = Foo<JSString>('a'.toJS);
  // `Pair<V, U>`: the first argument is the class's second parameter.
  final Pair<JSNumber, JSString> pair = Pair<JSNumber, JSString>('s'.toJS, 1.toJS);
  // `Twice<U, U>`: the first position wins, so both are the class's `A`.
  final Twice<JSNumber, JSString> twice = Twice<JSNumber, JSString>(1.toJS, 2.toJS);
  // The class's own bound governs.
  final Bnd<Shape> bnd = Bnd<Shape>(Shape(id: 1));
  // Overloads: a plain one, a mapped one and one with a parameter nothing fixes.
  final Mixed<JSNumber> mixed = Mixed<JSNumber>();
  final Mixed<JSNumber> mapped = Mixed<JSNumber>.overload2(1.toJS);
  final Mixed<JSNumber> loose = Mixed<JSNumber>.overload3(1.toJS, 'anything'.toJS);
  final Absent<JSNumber> absent = Absent<JSNumber>();
  final Defaulted<JSNumber, JSBoolean> defaulted = Defaulted<JSNumber, JSBoolean>(1.toJS);
  final Plain<JSNumber> plain = Plain<JSNumber>(1);
  final Maker<JSString> maker = Maker<JSString>('a'.toJS);
  // Not fixed by the return type: a named typedef for `JSAny?` accepts any JavaScript value.
  final Nest<JSNumber> nest = Nest<JSNumber>('anything'.toJS);
  final Loose<JSNumber> any = Loose<JSNumber>(1.toJS);
  // Inherited through the heritage arguments.
  final Sub sub = Sub(Item(n: 1));
  final Sub2<JSBoolean> sub2 = Sub2<JSBoolean>([true.toJS].toJS);
  final SubNest subNest = SubNest('anything'.toJS);
  print([foo, pair, twice, bnd, mixed, mapped, loose, absent, defaulted, plain, maker, nest, any, sub, sub2, subNest]);
}
