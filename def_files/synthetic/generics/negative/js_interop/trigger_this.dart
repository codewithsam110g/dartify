// Must FAIL analysis (INVALID_ASSIGNMENT): ../trigger_this.dart against the dart:js_interop output (CA-26).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/triggers.dart';

void main() {
  final Gen<JSString> wrong = Gen<JSNumber>().clone();
  print(wrong);
}
