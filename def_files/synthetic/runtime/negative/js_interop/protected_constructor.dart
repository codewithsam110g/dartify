// The dart:js_interop output (`--target js_interop`, D-06): unknown arguments are `JSAny?`, so the calls pass `.toJS`.
// Must FAIL analysis (NEW_WITH_UNDEFINED_CONSTRUCTOR_DEFAULT): a protected constructor is
// not callable from outside the class hierarchy either (CA-16).
import 'package:dc/js_interop/runtime/probe.dart';

void main() {
  final g = Guarded(1);
  print(g.n);
}
