// Must FAIL analysis, once per marked line: ../variants.dart against the dart:js_interop output (D-06).
// `Over.map` takes a `JSFunction`, so the closure that returns the wrong type is not an analysis error
// here; a Dart closure without `.toJS` is.
import 'dart:js_interop';

import 'package:dc/js_interop/generics/defaults.dart';
import 'package:dc/js_interop/generics/inherit.dart';
import 'package:dc/js_interop/generics/literals.dart' as literals;
import 'package:dc/js_interop/generics/nullable.dart' as nullable;
import 'package:dc/js_interop/generics/thisgeneric.dart' as this_generic;

void main() {
  // DAR-009, chained defaults: `Chain<number>` is `Chain<number, number, number[]>`.
  chained<JSString, JSNumber>(
    Chain<JSNumber, JSString, JSArray<JSNumber>>(a: 1.toJS, b: 'x'.toJS, c: [1.toJS].toJS), // ARGUMENT_TYPE_NOT_ASSIGNABLE
    Chain<JSString, JSString, JSArray<JSString>>(a: 'a'.toJS, b: 'b'.toJS, c: ['c'.toJS].toJS),
    Chain<JSString, JSNumber, JSArray<JSNumber>>(a: 'a'.toJS, b: 1.toJS, c: [2.toJS].toJS),
  );
  // DAR-009, a default that is a generic reference: `Wrapped<boolean>` holds a `Pair<boolean, boolean>`.
  wrapped<JSNumber>(Wrapped<JSBoolean, Pair<JSBoolean, JSString>>(value: Pair<JSBoolean, JSString>(a: true.toJS, b: 'x'.toJS), t: true.toJS)); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // DAR-021, two levels: `Leaf` takes `number[]` (`Mid<number> extends Base<number[]>`).
  Leaf(<JSString>['a'.toJS].toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Other(1.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // DAR-021, defaults: `OptKid extends Opt<boolean>` takes a `boolean` and an optional `boolean`.
  OptKid(true.toJS, 'x'.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // A callback crosses as a JSFunction.
  final JSString wrong = Over('x'.toJS).map<JSString>((JSString s) => 1.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // CA-26 in a subclass: what `Sub` inherits is a `Gen<JSString>`.
  final this_generic.Gen<JSNumber> bad = this_generic.Sub().clone(); // INVALID_ASSIGNMENT
  // DAR-011: `Box<T>` and `fn`'s inline object type are one generic type.
  literals.fn<JSString>(literals.Box<JSNumber>(value: 1.toJS)); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  literals.walk<JSNumber>(literals.Tree<JSNumber>(value: 'x'.toJS, children: <literals.Tree<JSNumber>>[].toJS)); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // DAR-010, a nullable function alias, a nullable generic collection and a slot of one.
  nullable.accepts<JSNumber>('x'.toJS, ((JSNumber x) {}).toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  nullable.Slot<JSNumber>(current: 'x'.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  print([wrong, bad]);
}
