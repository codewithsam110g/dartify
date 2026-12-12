// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): ../trigger_nullable_alias.dart against the dart:js_interop output (DAR-010).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/triggers.dart';

void main() {
  accept(42.toJS);
}
