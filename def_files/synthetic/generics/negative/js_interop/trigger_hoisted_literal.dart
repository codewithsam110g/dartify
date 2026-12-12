// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): ../trigger_hoisted_literal.dart against the dart:js_interop output (DAR-011).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/triggers.dart';

void main() {
  Box<JSString>(value: 42.toJS);
}
