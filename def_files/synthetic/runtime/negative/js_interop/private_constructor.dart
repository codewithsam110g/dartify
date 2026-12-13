// The dart:js_interop output (`--target js_interop`, D-06): unknown arguments are `JSAny?`, so the calls pass `.toJS`.
// Must FAIL analysis (NEW_WITH_UNDEFINED_CONSTRUCTOR_DEFAULT): TypeScript forbids
// `new Private()` (private constructor), so the extension type gets no constructor (CA-16).
import 'package:dc/js_interop/runtime/probe.dart';

void main() {
  final p = Private();
  print(p.x);
}
