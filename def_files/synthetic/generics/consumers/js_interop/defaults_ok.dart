// Must analyze CLEAN: ../defaults_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/defaults.dart';

void main() {
  sameName<JSBoolean>(Pair<JSString, JSString>(a: 'a'.toJS, b: 'b'.toJS));
  swapped<JSNumber, JSBoolean>(Pair<JSArray<JSNumber>, JSArray<JSNumber>>(a: [1.toJS].toJS, b: [2.toJS].toJS));
  chained<JSString, JSNumber>(
    Chain<JSNumber, JSNumber, JSArray<JSNumber>>(a: 1.toJS, b: 2.toJS, c: [3.toJS].toJS),
    Chain<JSString, JSString, JSArray<JSString>>(a: 'a'.toJS, b: 'b'.toJS, c: ['c'.toJS].toJS),
    Chain<JSString, JSNumber, JSArray<JSNumber>>(a: 'a'.toJS, b: 1.toJS, c: [2.toJS].toJS),
  );
  outer<JSNumber>(WithOuter<JSString, JSDate>(t: 'x'.toJS, u: JSDate(0)));
  wrapped<JSNumber>(
    Wrapped<JSBoolean, Pair<JSBoolean, JSBoolean>>(value: Pair<JSBoolean, JSBoolean>(a: true.toJS, b: false.toJS), t: true.toJS),
  );
  raw(Pair<JSNumber, JSString>(a: 1.toJS, b: 'b'.toJS));
  final Sub sub = Sub(a: 'a'.toJS, b: 'b'.toJS);
  final Pair<JSString, JSString> asPair = sub;
  final Bounded<Pair<JSString, JSString>> bounded = Bounded<Pair<JSString, JSString>>(value: asPair);
  aliased<JSNumber>(Items<JSString, JSArray<JSString>>(items: ['a'.toJS].toJS, first: 'b'.toJS));
  print([bounded]);
}
