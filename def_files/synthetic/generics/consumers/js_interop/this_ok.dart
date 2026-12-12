// Must analyze CLEAN: ../this_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/thisgeneric.dart';

void main() {
  final Gen<JSNumber> cloned = Gen<JSNumber>().clone();
  final Gen<JSString> inherited = Sub().clone();
  final Over over = Over().clone();
  final Mid<JSBoolean> mid = Mid<JSBoolean>().clone();
  final Gen<JSArray<JSBoolean>> viaMid = mid.clone();
  final Gen<JSNumber> chained = cloned.chain(cloned).chain(Gen<JSNumber>());
  final Gen<JSNumber>? maybe = cloned.maybe();
  final Impl impl = Impl().me();
  final Fluent<JSString> asFluent = impl;
  final Fluent<JSNumber> restated = Restated().me();
  final Plain plain = Plain().me();
  print([cloned, inherited, over, viaMid, chained, maybe, asFluent, restated, plain]);
}
