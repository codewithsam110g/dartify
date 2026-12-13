// The dart:js_interop output (`--target js_interop`, D-06): unknown arguments are `JSAny?`, so the calls pass `.toJS`.
// Must analyze CLEAN: the same API used the way the negative files do not.
// Without this a broken import would make every negative file "fail".
import 'dart:js_interop';

import 'package:dc/js_interop/runtime/probe.dart';

void main() {
  final JSDate created = epoch(0);
  final DateTime converted = created.toDateTime(isUtc: true);
  final JSDate back = JSDate.fromDateTime(converted);
  print(dateInfo(back));
  assertString('x'.toJS);
  final bool guard = isString('x'.toJS);
  final Private fromFactory = makePrivate();
  final Derived derived = Derived();
  final Guarded asBase = derived;
  print([guard, fromFactory.x, asBase.n]);
}
