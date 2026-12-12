// Must analyze CLEAN: ../inherit_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
// A callback is a `JSFunction` (`.toJS` on a Dart function whose types are JavaScript types).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/inherit.dart';

void main() {
  final Child child = Child('a'.toJS, 'b'.toJS, 'c'.toJS);
  final Mid<JSBoolean> mid = Mid<JSBoolean>([true.toJS].toJS);
  final Leaf leaf = Leaf([1.toJS, 2.5.toJS].toJS);
  final Other other = Other([3.toJS].toJS);
  final Own own = Own(1);
  final OptKid optKid = OptKid(true.toJS, false.toJS);
  final Conc conc = Conc(7.toJS);
  final Over over = Over('x'.toJS);
  final JSNumber mapped = over.map<JSNumber>(((JSString s) => s.toDart.length.toJS).toJS);
  final Base<JSString, JSString> base = over;
  final JSString picked = base.pair<JSString>('a'.toJS, 'b'.toJS);
  print([child, mid, leaf, other, own, optKid, conc, mapped, picked]);
}
