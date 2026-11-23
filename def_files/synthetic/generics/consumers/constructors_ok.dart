// Must analyze CLEAN: the construct signatures of constructors.d.ts and constructors_sub.d.ts as
// Dart constructors typed by the class's own parameters (HD-25). `negative/constructors.dart`
// calls them with the arguments TypeScript rejects.
import 'package:dc/generics/constructors.dart';
import 'package:dc/generics/constructors_sub.dart';

void main() {
  // `new <U>(x: U): Foo<U>`.
  final Foo<String> foo = Foo<String>('a');
  // `Pair<V, U>`: the first argument is the class's second parameter.
  final Pair<int, String> pair = Pair<int, String>('s', 1);
  // `Twice<U, U>`: the first position wins, so both are the class's `A`.
  final Twice<int, String> twice = Twice<int, String>(1, 2);
  // The class's own bound governs.
  final Bnd<Shape> bnd = Bnd<Shape>(Shape(id: 1));
  // Overloads: a plain one, a mapped one and one with a parameter nothing fixes.
  final Mixed<int> mixed = Mixed<int>();
  final Mixed<int> mapped = Mixed<int>.overload2(1);
  final Mixed<int> loose = Mixed<int>.overload3(1, 'anything');
  final Absent<int> absent = Absent<int>();
  final Defaulted<int, bool> defaulted = Defaulted<int, bool>(1);
  final Plain<int> plain = Plain<int>(1);
  final Maker<String> maker = Maker<String>('a');
  // Not fixed by the return type: a named typedef for dynamic accepts anything.
  final Nest<int> nest = Nest<int>('anything');
  final Loose<int> any = Loose<int>(1);
  // Inherited through the heritage arguments.
  final Sub sub = Sub(Item(n: 1));
  final Sub2<bool> sub2 = Sub2<bool>([true]);
  final SubNest subNest = SubNest('anything');
  print([foo, pair, twice, bnd, mixed, mapped, loose, absent, defaulted, plain, maker, nest, any, sub, sub2, subNest]);
}
