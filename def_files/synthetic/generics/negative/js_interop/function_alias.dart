// Must FAIL analysis: ../function_alias.dart against the dart:js_interop output (D-06). A function alias is a
// `JSFunction`, which does not carry its parameter types, so a callback of the wrong type is not an analysis
// error here (it is in the package:js output); null for the alias that is not nullable still is.
import 'dart:js_interop';

import 'package:dc/js_interop/generics/nullable.dart';

void main() {
  on<JSNumber>(null, null, null, null, null, null); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  on<JSNumber>(null, null, null, null, (JSNumber x) {}, null); // ARGUMENT_TYPE_NOT_ASSIGNABLE: no `.toJS`
}
