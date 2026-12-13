// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): ../trigger_default_pair.dart against the dart:js_interop output (DAR-009).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/triggers.dart';

void main() {
  f<JSNumber>(Pair<JSString, JSNumber>(a: 'a'.toJS, b: 1.toJS));
}
