// The dart:js_interop output (`--target js_interop`, D-06): unknown arguments are `JSAny?`, so the calls pass `.toJS`.
// Must FAIL analysis (USE_OF_VOID_RESULT): an assertion function returns
// nothing, so its result cannot be read as a bool (DAR-015).
import 'dart:js_interop';

import 'package:dc/js_interop/runtime/probe.dart';

void main() {
  bool ok = assertString('x'.toJS);
  if (assertTruthy(1.toJS)) {
    print(ok);
  }
}
