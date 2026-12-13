// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): ../trigger_inherited_constructor.dart against the dart:js_interop output (DAR-021).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/triggers.dart';

void main() {
  Child(42.toJS);
}
