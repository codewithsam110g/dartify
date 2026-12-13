// Must analyze CLEAN: the calls TypeScript accepts for triggers.d.ts, written in
// Dart (generic-consumer.ts in the audit). The files in ../negative/ call the same
// API with the arguments TypeScript rejects and must each fail.
import 'package:dc/generics/triggers.dart';

void main() {
  // DAR-009: `Pair<string>` is `Pair<string, string>` whatever `f` is parameterized by.
  final num fromPair = f<num>(Pair<String, String>(a: 'a', b: 'b'));
  // DAR-010: the string constraint and the `number | null` result are kept.
  final Maybe<num> result = accept('x');
  final num? maybeNumber = accept(null);
  final Maybe<String> maybeString = 'text';
  // DAR-011: the inline object type is generic in `g`'s parameter, and `Box<T>` is the same type.
  final String fromBox = g<String>(Box<String>(value: 'v'));
  final Box<int> boxed = Box<int>(value: 1);
  // DAR-021: `Child` inherits `Base<string>`'s constructor.
  final Child child = Child('a');
  final String inherited = child.value;
  final Base<String> asBase = child;
  // CA-26: `clone()` is typed by the class's own parameter.
  final Gen<int> cloned = Gen<int>().clone();
  final int viaClone = cloned.value;
  print([fromPair, result, maybeNumber, maybeString, fromBox, boxed, inherited, asBase, viaClone]);
}
