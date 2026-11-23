// Must FAIL analysis, once per marked call: a callback of the wrong type, and null for the
// function alias that is not nullable (nullable.d.ts).
import 'package:dc/generics/nullable.dart';

void main() {
  on<int>((String s) {}, null, null, null, (int x) {}, null); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  on<int>(null, null, null, null, null, null); // ARGUMENT_TYPE_NOT_ASSIGNABLE
}
