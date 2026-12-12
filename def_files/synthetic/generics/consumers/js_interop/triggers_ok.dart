// Must analyze CLEAN: ../triggers_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
// The files in ../../negative/js_interop/ call the same API with the arguments TypeScript rejects.
import 'dart:js_interop';

import 'package:dc/js_interop/generics/triggers.dart';

void main() {
  // DAR-009: `Pair<string>` is `Pair<string, string>` whatever `f` is parameterized by.
  final JSNumber fromPair = f<JSNumber>(Pair<JSString, JSString>(a: 'a'.toJS, b: 'b'.toJS));
  // DAR-010: the string constraint and the `number | null` result are kept.
  final Maybe<JSNumber> result = accept('x'.toJS);
  final JSNumber? maybeNumber = accept(null);
  final Maybe<JSString> maybeString = 'text'.toJS;
  // DAR-011: the inline object type is generic in `g`'s parameter, and `Box<T>` is the same type.
  final JSString fromBox = g<JSString>(Box<JSString>(value: 'v'.toJS));
  final Box<JSNumber> boxed = Box<JSNumber>(value: 1.toJS);
  // DAR-021: `Child` inherits `Base<string>`'s constructor.
  final Child child = Child('a'.toJS);
  final JSString inherited = child.value;
  final Base<JSString> asBase = child;
  // CA-26: `clone()` is typed by the class's own parameter.
  final Gen<JSNumber> cloned = Gen<JSNumber>().clone();
  final JSNumber viaClone = cloned.value;
  print([fromPair, result, maybeNumber, maybeString, fromBox, boxed, inherited, asBase, viaClone]);
}
